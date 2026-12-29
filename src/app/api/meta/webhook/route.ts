import { NextResponse, after } from "next/server";
import {
  MetaChannelAdapter, getMetaConfig, handleMetaEvent, parseWebhook,
  serverStore, verifySignature, verifyWebhookChallenge,
} from "@/lib/meta";
import { flushBatch, emptyEngine, type EngineState } from "@/lib/conversation";
import { loadBrain, loadPrimaryBrain } from "@/lib/brain-db";
import { prisma } from "@/lib/db";
import { modelReply } from "@/lib/model";
import { HttpMediaAdapters, getMediaConfig } from "@/lib/media";
import { persistMessengerTurn } from "@/lib/repo";
import { routePage } from "@/lib/meta-oauth";

export const dynamic = "force-dynamic";

// One in-memory engine per workspace: tenants never share conversations.
const engines = new Map<string, EngineState>();
const engineFor = (key: string) => engines.get(key) ?? emptyEngine();

/** Meta webhook verification handshake. Fail closed without verify token. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const challenge = verifyWebhookChallenge(
    { mode: url.searchParams.get("hub.mode"), token: url.searchParams.get("hub.verify_token"), challenge: url.searchParams.get("hub.challenge") },
    getMetaConfig().verifyToken,
  );
  if (challenge === null) return new NextResponse("verification failed", { status: 403 });
  return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

/**
 * Inbound Messenger/comment events for any connected Page.
 * Routing: Page ID -> connected DB channel (workspace + encrypted token),
 * else env legacy Page (CYBER COVE) -> primary workspace. Unknown or
 * disconnected Pages are rejected, never answered with another shop's brain.
 */
export async function POST(req: Request) {
  const config = getMetaConfig();
  if (!config.appSecret) return NextResponse.json({ error: "not_configured", detail: "META_APP_SECRET not set" }, { status: 503 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), config.appSecret))
    return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const db = prisma();
  const actions: string[] = [];
  for (const ev of parseWebhook(payload)) {
    // Prefer the connected row if a disconnected historical row also exists.
    const channel = db && ev.pageId
      ? await db.channel.findFirst({ where: { type: "MESSENGER", externalId: ev.pageId, status: "connected" } }).catch(() => null)
        ?? await db.channel.findFirst({ where: { type: "MESSENGER", externalId: ev.pageId } }).catch(() => null)
      : null;
    const route = routePage(ev.pageId, channel, config.pageId, config.pageAccessToken);
    if (route.kind === "reject") {
      actions.push(`rejected_${route.reason}`);
      console.info(JSON.stringify({ event: "meta_webhook_rejected", reason: route.reason, pageId: ev.pageId ?? null }));
      continue;
    }
    const primary = route.kind === "env_legacy" ? await loadPrimaryBrain() : null;
    const workspaceId = route.kind === "db" ? route.workspaceId : primary?.workspaceId ?? null;
    const brain = route.kind === "db" ? await loadBrain(route.workspaceId) : primary!.brain;
    const engineKey = workspaceId ?? `page:${ev.pageId}`;
    let engine = engineFor(engineKey);
    if (db && workspaceId) {
      const account = await db.creditAccount.findUnique({ where: { workspaceId } }).catch(() => null);
      engine = { ...engine, credits: account?.balance ?? 0,
        trialDaysLeft: account?.trialEndsAt ? Math.max(0, Math.ceil((account.trialEndsAt.getTime() - Date.now()) / 86400_000)) : 0 };
    }
    const adapter = new MetaChannelAdapter({ ...config, pageAccessToken: route.pageToken, pageId: ev.pageId });
    const mediaConfig = getMediaConfig();
    let r;
    try {
      r = await handleMetaEvent(ev, { engine, brain, adapter, dedupe: serverStore.dedupe,
        expectedPageId: ev.pageId, channelStore: serverStore.channelStore,
        postCommentRules: serverStore.postRules,
        onLead: (lead) => { serverStore.leads = [lead, ...serverStore.leads].slice(0, 500); },
        origin: new URL(req.url).origin, media: { adapters: new HttpMediaAdapters(mediaConfig), pricing: mediaConfig } });
    } catch (e) {
      console.info(JSON.stringify({ event: "meta_event_failed", kind: ev.kind, detail: String(e).slice(0, 160) }));
      actions.push("event_failed_logged"); continue;
    }
    engines.set(engineKey, r.engine);
    if (route.kind === "env_legacy") serverStore.engine = r.engine;
    actions.push(r.action);
    console.info(JSON.stringify({ event: "meta_webhook", kind: ev.kind, action: r.action, pageId: ev.pageId ?? null, route: route.kind }));
    if (r.action === "batched_15s" && r.conversationId) {
      const convId = r.conversationId, psid = ev.senderId ?? "";
      const envWait = process.env.META_BATCH_WAIT_MS;
      const waitMs = envWait !== undefined
        ? Math.min(120_000, Math.max(0, Number(envWait) || 0))
        : Math.min(120_000, Math.max(0, (r.channel?.waitSeconds ?? 4) * 1000));
      after(async () => {
        if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
        const before = engineFor(engineKey).conversations.find((c) => c.id === convId)?.messages.length ?? 0;
        const flushed = flushBatch(engineFor(engineKey), brain, convId, Date.now(), { origin: new URL(req.url).origin });
        engines.set(engineKey, flushed);
        if (route.kind === "env_legacy") serverStore.engine = flushed;
        const convAfter = flushed.conversations.find((c) => c.id === convId);
        let replies = convAfter?.messages.slice(before).filter((m) => m.from === "cbot") ?? [];
        const aiReply = replies.find((m) => !m.outbound && m.meta?.startsWith("mock-ai"));
        if (aiReply && ev.text) {
          const history = (convAfter?.messages ?? []).filter((m) => m.from === "customer" || m.from === "cbot")
            .slice(-7, -1).map((m) => ({ from: m.from as "customer" | "cbot", text: m.text }));
          const m = await modelReply({ brain, customerText: ev.text, fallbackText: aiReply.text, history });
          console.info(JSON.stringify({ event: "model_reply", ok: m.ok, error: m.ok ? null : m.error }));
          if (m.ok) replies = replies.map((x) => x.id === aiReply.id ? { ...x, text: m.text } : x);
        }
        if (replies.length && psid) {
          const lastCustomerAt = Math.max(...(convAfter?.messages.filter((m) => m.from === "customer").map((m) => m.at) ?? [Date.now()]));
          for (const reply of replies) {
            const send = reply.outbound
              ? await adapter.sendOutbound(psid, reply.outbound, lastCustomerAt)
              : await adapter.sendText(psid, reply.text, lastCustomerAt);
            console.info(JSON.stringify({ event: "meta_reply_send", ok: send.ok, error: send.error ?? null, detail: send.detail ?? null, kind: reply.outbound?.kind ?? "text" }));
            if (!send.ok) break;
          }
        } else {
          console.info(JSON.stringify({ event: "meta_reply_none", conversationId: convId }));
        }
        const reply = replies.at(-1);
        await persistMessengerTurn({
          pageId: ev.pageId ?? "", psid, expectedWorkspaceId: workspaceId ?? undefined,
          customerText: ev.text, providerMessageId: ev.providerMessageId,
          replyText: replies.map((m) => m.text).join("\n---\n") || undefined,
          replyCredit: reply?.meta?.includes("credit 1") ? 1 : 0,
          mode: convAfter?.mode, handoverReason: convAfter?.handoverReason,
          pageAccessToken: route.pageToken,
        }).catch((e) => console.info(JSON.stringify({ event: "meta_persist_failed", detail: String(e).slice(0, 160) })));
      });
    }
  }
  return NextResponse.json({ received: true, actions });
}
