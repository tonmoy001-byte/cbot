import { NextResponse } from "next/server";
import { verifySignature, verifyWebhookChallenge } from "@/lib/meta";
import { getSurfacesConfig, parseWhatsAppWebhook } from "@/lib/surfaces";

export const dynamic = "force-dynamic";

/** Official WhatsApp Business API webhook. No linked-device/QR route. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const challenge = verifyWebhookChallenge(
    { mode: url.searchParams.get("hub.mode"), token: url.searchParams.get("hub.verify_token"), challenge: url.searchParams.get("hub.challenge") },
    getSurfacesConfig().waVerifyToken,
  );
  if (!challenge) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(challenge, { status: 200 });
}

export async function POST(req: Request) {
  const config = getSurfacesConfig();
  const raw = await req.text();
  if (!config.waAppSecret) return NextResponse.json({ error: "not_configured", detail: "META_APP_SECRET not set — webhook rejected." }, { status: 503 });
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), config.waAppSecret))
    return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  const events = parseWhatsAppWebhook(JSON.parse(raw || "{}"));
  // Events are acknowledged; conversation wiring runs when DB/queue phase lands.
  return NextResponse.json({ ok: true, events: events.length });
}
