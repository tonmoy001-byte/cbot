import { NextResponse } from "next/server";
import { getBrain, publicBrain, setBrain } from "@/lib/brain-store";
import { createPublicOrder, getPublicOrder, orderStore, updatePublicOrderStatus, type PublicOrderStatus } from "@/lib/orders";
import { ownerKeyOk } from "@/lib/billing-server";
import { clientIp, rateLimit, readJson } from "@/lib/http-guard";
import { sessionTokenFromCookie } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";

export const dynamic = "force-dynamic";

/**
 * Brain write gate (live fix): a stranger must never overwrite the shop
 * catalog/instructions. Allowed: DB session ADMIN+, owner key header, or
 * explicit demo opt-in env. Otherwise fail closed.
 */
async function brainWriteAllowed(req: Request): Promise<boolean> {
  if (ownerKeyOk(req)) return true;
  if (process.env.DATABASE_URL) {
    const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
    return Boolean(requireRole(user, "ADMIN"));
  }
  return process.env.CBOT_ALLOW_DEMO_BRAIN_WRITE === "true";
}

/** Create pending COD order from product/shop page. Reads the shared brain store. */
export async function POST(req: Request) {
  const body = await readJson(req, 512_000);
  if (!body) return NextResponse.json({ error: "Invalid or oversized JSON body." }, { status: 400 });
  if (body.action === "brain") {
    const rl = rateLimit(`brain:${clientIp(req)}`, 30, 60_000);
    if (!rl.allowed) return NextResponse.json({ error: "Too many requests." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
    if (!(await brainWriteAllowed(req)))
      return NextResponse.json({
        error: "brain_write_forbidden",
        detail: "Login as ADMIN (database mode) or send x-cbot-owner-key. Demo writes need CBOT_ALLOW_DEMO_BRAIN_WRITE=true. Nothing changed.",
      }, { status: 403 });
    const r = setBrain(body.brain);
    if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true, demo: !process.env.DATABASE_URL, products: r.brain!.products.length });
  }
  const phone = String(body.phone ?? "").replace(/\D/g, "");
  const rl = rateLimit(`order:${clientIp(req)}:${phone.slice(-11)}`, 10, 10 * 60_000);
  if (!rl.allowed)
    return NextResponse.json({ error: "Too many order attempts. Please wait and try again." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]).slice(0, 50).map((i) => ({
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
    teamNotified: "queued-demo", demo: !process.env.DATABASE_URL,
    note: "Pending Website — human confirms before dispatch. Nothing charged, no message sent." }, { status: 201 });
}
/** ?brain=1 public catalog snapshot (no private brain data); else status link. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("brain") === "1")
    return NextResponse.json({ brain: publicBrain(), demo: !process.env.DATABASE_URL, public: true });
  const order = getPublicOrder(orderStore(), url.searchParams.get("id") ?? "", url.searchParams.get("token") ?? "");
  if (!order) return NextResponse.json({ error: "Order not found or link invalid." }, { status: 404 });
  return NextResponse.json({ order, demo: !process.env.DATABASE_URL });
}
/** Team status change, gated by CBOT_TEAM_DEMO_KEY (503 unset, never open). */
export async function PATCH(req: Request) {
  const key = process.env.CBOT_TEAM_DEMO_KEY;
  if (!key) return NextResponse.json({ error: "not_configured: set CBOT_TEAM_DEMO_KEY for team status updates." }, { status: 503 });
  const rl = rateLimit(`order-patch:${clientIp(req)}`, 30, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Too many requests." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  const { safeEqual } = await import("@/lib/auth");
  if (!safeEqual(req.headers.get("x-cbot-team-key") ?? "", key))
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const body = await readJson(req, 16_000);
  if (!body) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  const r = updatePublicOrderStatus(orderStore(), String(body.id ?? ""),
    String(body.status ?? "") as PublicOrderStatus, Date.now(), getBrain());
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ order: r.order, demo: !process.env.DATABASE_URL,
    note: "Customer status link now shows this status. No message sent." });
}
