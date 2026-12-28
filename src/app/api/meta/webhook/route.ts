import { NextResponse, after } from "next/server";
import {
  MetaChannelAdapter, getMetaConfig, handleMetaEvent, parseWebhook,
  serverStore, verifySignature, verifyWebhookChallenge,
} from "@/lib/meta";
import { flushBatch } from "@/lib/conversation";
import { seedBrain } from "@/lib/catalog";
import { HttpMediaAdapters, getMediaConfig } from "@/lib/media";
import { persistMessengerTurn } from "@/lib/repo";

export const dynamic = "force-dynamic";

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
 * Inbound Messenger/comment events. Signature required (401 bad, 503 when
 * META_APP_SECRET unset). Messages batch 15s (Phase 2 engine), then the
 * grounded reply is sent through the adapter — not_configured without a
 * Page token, never a fake send. In-memory store until DB phase.
 */
export async function POST(req: Request) {
  const config = getMetaConfig();
  if (!config.appSecret) return NextResponse.json({ error: "not_configured", detail: "META_APP_SECRET not set" }, { status: 503 });
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), config.appSecret))
    return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const adapter = new MetaChannelAdapter(config);
  const actions: string[] = [];
  for (const ev of parseWebhook(payload)) {
    const mediaConfig = getMediaConfig();
    const r = await handleMetaEvent(ev, { engine: serverStore.engine, adapter, dedupe: serverStore.dedupe, media: { adapters: new HttpMediaAdapters(mediaConfig), pricing: mediaConfig } });
    serverStore.engine = r.engine;
    actions.push(r.action);
    console.info(JSON.stringify({ event: "meta_webhook", kind: ev.kind, action: r.action, pageId: ev.pageId ?? null }));
    if (r.action === "batched_15s" && r.conversationId) {
      const convId = r.conversationId, psid = ev.senderId ?? "";
      const waitMs = Math.min(15_000, Math.max(0, Number(process.env.META_BATCH_WAIT_MS ?? 3000) || 0));
      // after() keeps the serverless function alive past the response;
      // a bare setTimeout+unref is frozen/killed on Vercel (no-reply bug).
      after(async () => {
        if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
        const conv = serverStore.engine.conversations.find((c) => c.id === convId);
        const before = conv?.messages.length ?? 0;
        serverStore.engine = flushBatch(serverStore.engine, seedBrain, convId);
        const convAfter = serverStore.engine.conversations.find((c) => c.id === convId);
        const reply = convAfter?.messages.slice(before).find((m) => m.from === "cbot");
        // Phase 9: persist conversation/messages/ledger when DB present.
        await persistMessengerTurn({
          pageId: ev.pageId ?? config.pageId ?? "", psid,
          customerText: ev.text, providerMessageId: ev.providerMessageId,
          replyText: reply?.text, replyCredit: reply?.meta?.includes("credit 1") ? 1 : 0,
          mode: convAfter?.mode, handoverReason: convAfter?.handoverReason,
          pageAccessToken: config.pageAccessToken,
        }).catch((e) => console.info(JSON.stringify({ event: "meta_persist_failed", detail: String(e).slice(0, 160) })));
        if (reply && psid) {
          const lastCustomerAt = Math.max(...(convAfter?.messages.filter((m) => m.from === "customer").map((m) => m.at) ?? [Date.now()]));
          const send = await adapter.sendText(psid, reply.text, lastCustomerAt);
          console.info(JSON.stringify({ event: "meta_reply_send", ok: send.ok, error: send.error ?? null, detail: send.detail ?? null }));
        } else {
          console.info(JSON.stringify({ event: "meta_reply_none", conversationId: convId }));
        }
      });
    }
  }
  return NextResponse.json({ received: true, actions });
}
