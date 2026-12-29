import { NextResponse } from "next/server";
import { loadPrimaryBrain } from "@/lib/brain-db";
import { AI_DISCLOSURE, WIDGET_DAILY_LIMIT, pollWidgetMessages, postWidgetMessage, widgetVoiceStatus } from "@/lib/surfaces";
import { setWidgetStore, widgetStore } from "@/lib/widget-server";
import { clientIp, rateLimit, readJson } from "@/lib/http-guard";
import { modelReply } from "@/lib/model";

export const dynamic = "force-dynamic";

/** Cursor polling: GET ?visitorId=..&after=<seq> */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const visitorId = url.searchParams.get("visitorId") ?? "";
  const after = Number(url.searchParams.get("after") ?? 0) || 0;
  if (!visitorId) return NextResponse.json({ error: "visitorId required" }, { status: 400 });
  const store = widgetStore();
  const { messages, cursor } = pollWidgetMessages(store, visitorId, after);
  return NextResponse.json({ messages, cursor, disclosure: AI_DISCLOSURE, dailyLimit: WIDGET_DAILY_LIMIT, voice: widgetVoiceStatus(), credits: store.credits ?? null });
}

export async function POST(req: Request) {
  const rl = rateLimit(`widget:${clientIp(req)}`, 60, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Too many messages. Please wait a minute." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  const body = (await readJson(req, 16_000) ?? {}) as { visitorId?: string; text?: string };
  const origin = req.headers.get("origin") ?? req.headers.get("referer") ?? undefined;
  const { brain } = await loadPrimaryBrain();
  const result = postWidgetMessage(widgetStore(), String(body.visitorId ?? ""), String(body.text ?? ""), brain, Date.now(), { origin });
  setWidgetStore(result.store);
  if (result.error) return NextResponse.json({ error: result.error, remaining: result.remaining, credits: result.credits }, { status: result.status });
  // Real model wording when configured; grounded reply stays on any failure.
  if (result.reply && result.reply.source === "mock-ai") {
    const m = await modelReply({ brain, customerText: String(body.text ?? ""), fallbackText: result.reply.text });
    if (m.ok) {
      const store2 = { ...result.store, messages: result.store.messages.map((x) => x.seq === result.reply!.seq ? { ...x, text: m.text, source: "model" } : x) };
      setWidgetStore(store2); result.reply = { ...result.reply, text: m.text, source: "model" };
    }
  }
  const { messages, cursor } = pollWidgetMessages(widgetStore(), String(body.visitorId), 0);
  return NextResponse.json({ reply: result.reply, messages, cursor, remaining: result.remaining, credits: result.credits, disclosure: AI_DISCLOSURE });
}
