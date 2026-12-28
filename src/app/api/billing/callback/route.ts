import { NextResponse } from "next/server";
import { confirmTopup, getPaymentConfig, paymentAdapters } from "@/lib/billing";
import { billingStore, setBillingStore } from "@/lib/billing-server";

/**
 * bKash callback: verify with provider first (execute + amount + invoice),
 * then idempotent grant. Duplicate callbacks grant once. Without bKash
 * credentials this fails closed as not_configured — no credit granted.
 */
export async function POST(req: Request) {
  let body: { topupId?: string; paymentId?: string };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const state = billingStore();
  const topup = (state.topups ?? []).find((t) => t.id === body.topupId);
  if (!topup) return NextResponse.json({ error: "topup_not_found" }, { status: 404 });
  if (topup.status === "paid")
    return NextResponse.json({ status: "already_paid", granted: false, duplicate: true });
  const v = await paymentAdapters(getPaymentConfig()).bkash.verifyPayment(topup, { paymentId: body.paymentId });
  if (!v.ok) {
    return NextResponse.json({ status: v.error, detail: v.detail, granted: false },
      { status: v.error === "not_configured" ? 503 : 400 });
  }
  const r = confirmTopup(state, topup.id, { amountBdt: v.amountBdt!, providerRef: v.providerRef! });
  setBillingStore(r.state);
  return NextResponse.json({ status: r.granted ? "paid" : "rejected", granted: r.granted, duplicate: Boolean(r.duplicate), error: r.error });
}
