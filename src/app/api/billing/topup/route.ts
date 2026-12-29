import { NextResponse } from "next/server";
import { createTopup, getPaymentConfig, paymentAdapters, type PaymentMethod } from "@/lib/billing";
import { billingStore, setBillingStore } from "@/lib/billing-server";

/** Create a pending top-up intent. Never grants credit, never fake-paid. */
export async function POST(req: Request) {
  let body: { amountBdt?: number; method?: string; termsAccepted?: boolean };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const method: PaymentMethod = (["bkash","manual-qr","nagad","card","bank"].includes(body.method ?? "") ? body.method : "manual-qr") as PaymentMethod;
  const r = createTopup(billingStore(), Number(body.amountBdt), method, Date.now(), { termsAccepted: body.termsAccepted === true });
  if (r.error || !r.topup) return NextResponse.json({ error: r.error }, { status: 400 });
  setBillingStore(r.state);
  const pay = await paymentAdapters(getPaymentConfig())[method].createPayment(r.topup);
  if (!pay.ok) {
    return NextResponse.json(
      { topup: r.topup, payment: { status: pay.error, detail: pay.detail } },
      { status: pay.error === "not_configured" ? 503 : 502 });
  }
  return NextResponse.json({ topup: r.topup, payment: { status: "pending", paymentId: pay.paymentId, redirectUrl: pay.redirectUrl, instructions: pay.instructions, qrPayload: pay.qrPayload, qrExpiresAt: pay.qrExpiresAt, qrTtlSeconds: pay.qrTtlSeconds } });
}
