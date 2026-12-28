import { createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { getPaymentConfig } from "@/lib/billing";

/**
 * Generic payment webhook placeholder, honest + fail-closed:
 * no PAYMENT_WEBHOOK_SECRET = 503 not_configured; bad signature = 401.
 * Signature is HMAC-SHA256 hex of the raw body in x-cbot-signature.
 * Verified events are acknowledged only — credit grant happens through
 * provider verification / owner confirm until a real provider is wired.
 */
export async function POST(req: Request) {
  const secret = getPaymentConfig().webhookSecret;
  if (!secret)
    return NextResponse.json({ status: "not_configured", detail: "PAYMENT_WEBHOOK_SECRET not set — webhook disabled, nothing granted." }, { status: 503 });
  const raw = await req.text();
  const sig = req.headers.get("x-cbot-signature") ?? "";
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b))
    return NextResponse.json({ status: "bad_signature" }, { status: 401 });
  return NextResponse.json({ status: "received_unprocessed", detail: "Signature verified. No provider wired yet — no credit granted by webhook alone." });
}
