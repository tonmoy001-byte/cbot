import { NextResponse } from "next/server";
import { getBrain } from "@/lib/brain-store";
import { AI_DISCLOSURE, WIDGET_DAILY_LIMIT, pollWidgetMessages, postWidgetMessage, widgetVoiceStatus } from "@/lib/surfaces";
import { setWidgetStore, widgetStore } from "@/lib/widget-server";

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
  const body = (await req.json().catch(() => ({}))) as { visitorId?: string; text?: string };
  const origin = req.headers.get("origin") ?? req.headers.get("referer") ?? undefined;
  const result = postWidgetMessage(widgetStore(), String(body.visitorId ?? ""), String(body.text ?? ""), getBrain(), Date.now(), { origin });
  setWidgetStore(result.store);
  if (result.error) return NextResponse.json({ error: result.error, remaining: result.remaining, credits: result.credits }, { status: result.status });
  const { messages, cursor } = pollWidgetMessages(result.store, String(body.visitorId), 0);
  return NextResponse.json({ reply: result.reply, messages, cursor, remaining: result.remaining, credits: result.credits, disclosure: AI_DISCLOSURE });
}
