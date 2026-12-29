import { NextResponse } from "next/server";
import { applyPaylinkActivation, normalizeEngine } from "@/lib/billing";
import { billingStore, ownerKeyOk, paylinkStore, setBillingStore, setPaylinkStore } from "@/lib/billing-server";
import { confirmPaymentLink, createPaymentLink, paylinkCopyMessage, payerView, type PaylinkPurpose } from "@/lib/paylinks";

/** Owner-gated payment-link create/confirm. Fail-closed without
 *  CBOT_OWNER_KEY env + x-cbot-owner-key header. Payer GET needs token. */
export async function POST(req: Request) {
  if (!ownerKeyOk(req))
    return NextResponse.json({ error: "not_configured_or_forbidden", detail: "Owner key required (CBOT_OWNER_KEY env + x-cbot-owner-key header). Nothing created/confirmed." }, { status: 503 });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const actor = { userId: "owner", workspaceId: "cbot", role: "OWNER" as const };
  if (body.action === "confirm") {
    const r = confirmPaymentLink(paylinkStore(), actor, String(body.id ?? ""),
      { kind: "owner-confirm", providerRef: String(body.providerRef ?? ""), amountBdt: Number(body.amountBdt) });
    if (!r.paid || !r.link) return NextResponse.json({ paid: false, error: r.error, detail: r.detail, duplicate: Boolean(r.duplicate) }, { status: r.duplicate ? 200 : 400 });
    setPaylinkStore(r.links);
    const act = applyPaylinkActivation(billingStore(), r.link);
    setBillingStore(act.state);
    return NextResponse.json({ paid: true, activation: r.activation, activated: act.activated, detail: act.detail,
      ownerNotification: r.ownerNotification, balance: normalizeEngine(act.state).credits,
      whatsappSub: normalizeEngine(act.state).whatsappSub });
  }
  const r = createPaymentLink(paylinkStore(), actor, {
    title: String(body.title ?? ""), amountBdt: Number(body.amountBdt),
    purpose: (body.purpose as PaylinkPurpose) ?? "general",
    whatsappMonths: body.whatsappMonths ? Number(body.whatsappMonths) : undefined,
    shopName: body.shopName ? String(body.shopName) : undefined,
    payerName: body.payerName ? String(body.payerName) : undefined,
    payerPhone: body.payerPhone ? String(body.payerPhone) : undefined,
  });
  if (!r.link || !r.token || !r.path) return NextResponse.json({ error: r.error, detail: r.detail }, { status: 400 });
  setPaylinkStore(r.links);
  return NextResponse.json({ id: r.link.id, path: r.path, purpose: r.link.purpose,
    amountBdt: r.link.amountBdt, remainingToday: r.remainingToday,
    copyMessage: paylinkCopyMessage(r.link, r.path) });
}
export async function GET(req: Request) {
  const url = new URL(req.url);
  const view = payerView(paylinkStore(), url.searchParams.get("id") ?? "", url.searchParams.get("token") ?? "");
  if (!view) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(view);
}
