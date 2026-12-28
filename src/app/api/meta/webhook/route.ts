import { NextResponse } from "next/server";
import {
  MetaChannelAdapter, getMetaConfig, handleMetaEvent, parseWebhook,
  serverStore, verifySignature, verifyWebhookChallenge,
} from "@/lib/meta";
import { flushBatch } from "@/lib/conversation";
import { seedBrain } from "@/lib/catalog";
import { HttpMediaAdapters, getMediaConfig } from "@/lib/media";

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
    if (r.action === "batched_15s" && r.conversationId) {
      const convId = r.conversationId, psid = ev.senderId ?? "";
      const old = serverStore.timers.get(convId);
      if (old) clearTimeout(old);
      const timer = setTimeout(async () => {
        serverStore.timers.delete(convId);
        const conv = serverStore.engine.conversations.find((c) => c.id === convId);
        const before = conv?.messages.length ?? 0;
        serverStore.engine = flushBatch(serverStore.engine, seedBrain, convId);
        const after = serverStore.engine.conversations.find((c) => c.id === convId);
        const reply = after?.messages.slice(before).find((m) => m.from === "cbot");
        if (reply && psid) {
          const lastCustomerAt = Math.max(...(after?.messages.filter((m) => m.from === "customer").map((m) => m.at) ?? [Date.now()]));
          await adapter.sendText(psid, reply.text, lastCustomerAt); // not_configured without token; no fake success recorded
        }
      }, 15_000);
      timer.unref?.();
      serverStore.timers.set(convId, timer);
    }
  }
  return NextResponse.json({ received: true, actions });
}
