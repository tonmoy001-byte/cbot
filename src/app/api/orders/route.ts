import { NextResponse } from "next/server";
import { getBrain, setBrain } from "@/lib/brain-store";
import { createPublicOrder, getPublicOrder, orderStore, updatePublicOrderStatus, type PublicOrderStatus } from "@/lib/orders";

export const dynamic = "force-dynamic";

/** Create pending COD order from product/shop page. Reads the shared brain store. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  // Dashboard brain edits -> shared server brain (single brain for all surfaces).
  // Demo mode (no DATABASE_URL) is open + labelled; with a DB, session cookie required.
  if (body.action === "brain") {
    if (process.env.DATABASE_URL && !/(?:^|;\s*)cbot_session=/.test(req.headers.get("cookie") ?? ""))
      return NextResponse.json({ error: "Login required to edit the brain." }, { status: 401 });
    const r = setBrain(body.brain);
    if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true, demo: !process.env.DATABASE_URL, products: r.brain!.products.length });
  }
  const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]).map((i) => ({
    productId: String(i.productId ?? ""), variant: String(i.variant ?? ""), qty: Number(i.qty) || 1 })) : undefined;
  const r = createPublicOrder(orderStore(), getBrain(), {
    productId: String(body.productId ?? items?.[0]?.productId ?? ""), variant: String(body.variant ?? ""),
    qty: Number(body.qty) || 1, zone: String(body.zone ?? ""),
    name: String(body.name ?? ""), phone: String(body.phone ?? ""),
    address: String(body.address ?? ""), discountReq: Number(body.discountReq) || 0,
    offerCode: String(body.offerCode ?? "") || undefined, items,
    source: body.source === "Website" ? "Website" : "Product page",
  });
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ order: r.order, bill: r.bill, statusPath: r.statusPath, trackingPath: r.statusPath,
    teamNotified: "queued-demo", demo: true,
    note: "Pending Website — human confirms before dispatch. Nothing charged, no message sent." }, { status: 201 });
}
/** ?brain=1 shared brain snapshot; else customer status link (id + secret token). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("brain") === "1")
    return NextResponse.json({ brain: getBrain(), demo: !process.env.DATABASE_URL });
  const order = getPublicOrder(orderStore(), url.searchParams.get("id") ?? "", url.searchParams.get("token") ?? "");
  if (!order) return NextResponse.json({ error: "Order not found or link invalid." }, { status: 404 });
  return NextResponse.json({ order, demo: true });
}
/** Team status change, gated by CBOT_TEAM_DEMO_KEY (503 unset, never open). */
export async function PATCH(req: Request) {
  const key = process.env.CBOT_TEAM_DEMO_KEY;
  if (!key) return NextResponse.json({ error: "not_configured: set CBOT_TEAM_DEMO_KEY for team status updates." }, { status: 503 });
  if (req.headers.get("x-cbot-team-key") !== key)
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = updatePublicOrderStatus(orderStore(), String(body.id ?? ""),
    String(body.status ?? "") as PublicOrderStatus, Date.now(), getBrain());
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ order: r.order, demo: true,
    note: "Customer status link now shows this status. No message sent." });
}
