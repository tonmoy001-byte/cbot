import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { publicBrain } from "@/lib/brain-store";
import { loadPrimaryBrain, primaryWorkspace, saveBrain } from "@/lib/brain-db";
import { createPublicOrder, newOrderStore, type PublicOrderStatus } from "@/lib/orders";
import { ownerKeyOk } from "@/lib/billing-server";
import { clientIp, rateLimit, readJson } from "@/lib/http-guard";
import { safeEqual, sessionTokenFromCookie } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";
import { prisma } from "@/lib/db";
import { sha256 } from "@/lib/complete";

export const dynamic = "force-dynamic";

const DB_STATUS: Record<PublicOrderStatus, "DRAFT" | "CONFIRMED" | "SHIPPED" | "DELIVERED" | "CANCELLED"> = {
  pending: "DRAFT", confirmed: "CONFIRMED", shipped: "SHIPPED", delivered: "DELIVERED", cancelled: "CANCELLED",
};
const NEXT: Record<string, string[]> = {
  DRAFT: ["CONFIRMED", "CANCELLED"], CONFIRMED: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED", "CANCELLED"], DELIVERED: [], CANCELLED: [], RETURNED: [],
};
const maskPhone = (p: string | null) => (p && p.length >= 7 ? `${p.slice(0, 3)}****${p.slice(-3)}` : "****");

function dbOrderView(o: Record<string, unknown>) {
  const items = (o.items && typeof o.items === "object" ? o.items : {}) as Record<string, unknown>;
  const lines = Array.isArray(items.lines) ? items.lines as Record<string, unknown>[] : [];
  const status = String(o.status);
  return {
    id: String(o.id), status: status === "DRAFT" ? "pending" : status.toLowerCase(),
    productName: String(lines[0]?.productName ?? "Order"), qty: Number(lines[0]?.qty ?? 1),
    items: lines, subtotal: Number(o.subtotalBdt), delivery: Number(o.deliveryBdt),
    discount: Number(o.discountBdt), total: Number(o.totalBdt), zone: o.zone ?? null,
    eta: items.eta ?? null, payment: "COD", at: new Date(String(o.createdAt)).getTime(),
    customerName: o.name ?? null, customerPhone: maskPhone(typeof o.phone === "string" ? o.phone : null),
    source: items.source ?? null, fakeScore: items.fakeScore ?? null,
  };
}

/** Create pending COD order from product/shop page. Persisted in DB. */
export async function POST(req: Request) {
  const body = await readJson(req, 512_000);
  if (!body) return NextResponse.json({ error: "Invalid or oversized JSON body." }, { status: 400 });
  if (body.action === "brain") {
    const rl = rateLimit(`brain:${clientIp(req)}`, 30, 60_000);
    if (!rl.allowed) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
    const workspaceId = requireRole(user, "ADMIN") && user ? user.workspaceId
      : ownerKeyOk(req) ? (await primaryWorkspace().catch(() => null))?.id : null;
    if (!workspaceId)
      return NextResponse.json({ error: "brain_write_forbidden",
        detail: "Login as ADMIN or send x-cbot-owner-key. Nothing changed." }, { status: 403 });
    const r = await saveBrain(workspaceId, body.brain);
    if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true, products: r.brain!.products.length });
  }
  const db = prisma();
  if (!db) return NextResponse.json({ error: "not_configured: database is not connected, order not created." }, { status: 503 });
  const phone = String(body.phone ?? "").replace(/\D/g, "");
  const rl = rateLimit(`order:${clientIp(req)}:${phone.slice(-11)}`, 10, 10 * 60_000);
  if (!rl.allowed)
    return NextResponse.json({ error: "Too many order attempts. Please wait and try again." }, { status: 429 });
  const { brain, workspaceId } = await loadPrimaryBrain();
  if (!workspaceId) return NextResponse.json({ error: "not_configured: shop workspace unavailable." }, { status: 503 });
  const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]).slice(0, 50).map((i) => ({
    productId: String(i.productId ?? ""), variant: String(i.variant ?? ""), qty: Number(i.qty) || 1 })) : undefined;
  const store = newOrderStore();
  const r = createPublicOrder(store, brain, {
    productId: String(body.productId ?? items?.[0]?.productId ?? ""), variant: String(body.variant ?? ""),
    qty: Number(body.qty) || 1, zone: String(body.zone ?? ""),
    name: String(body.name ?? ""), phone: String(body.phone ?? ""),
    address: String(body.address ?? ""), discountReq: Number(body.discountReq) || 0,
    offerCode: String(body.offerCode ?? "") || undefined, items,
    source: body.source === "Website" ? "Website" : "Product page",
  });
  if (r.error || !r.order) return NextResponse.json({ error: r.error ?? "Order failed." }, { status: 400 });
  const internal = store.orders.get(r.order.id)!;
  const saved = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    const order = await tx.order.create({ data: {
      id: internal.id, workspaceId, status: "DRAFT",
      items: { lines: internal.items ?? [], eta: internal.eta, source: internal.source ?? null,
        fakeScore: internal.fakeScore ?? null } as unknown as object,
      subtotalBdt: internal.subtotal, deliveryBdt: internal.delivery ?? 0,
      discountBdt: internal.discount, totalBdt: internal.total,
      name: internal.customerName, phone: internal.customerPhone,
      address: internal.customerAddress, zone: internal.zone,
      statusTokenHash: internal.tokenHash,
      riskScore: internal.fakeScore?.score ?? 0,
      riskLabel: internal.fakeScore?.verdict ?? "safe",
      riskReasons: (internal.fakeScore?.reasons ?? []) as unknown as object,
    } });
    for (const line of internal.items ?? []) {
      await tx.product.updateMany({
        where: { workspaceId, sku: line.sku, stock: { gte: line.qty } },
        data: { stock: { decrement: line.qty } },
      });
    }
    await tx.notification.create({ data: { workspaceId, type: "new-order",
      body: `New order ${internal.id}: total ৳${internal.total.toLocaleString("en-BD")} COD, ${internal.zone}. Confirm by phone.` } });
    return order;
  }).catch(() => null);
  if (!saved) return NextResponse.json({ error: "Order could not be saved. Please try again." }, { status: 500 });
  return NextResponse.json({ order: r.order, bill: r.bill, statusPath: r.statusPath,
    trackingPath: r.statusPath, teamNotified: "dashboard-notification",
    note: "Pending — human confirms before dispatch. Nothing charged online." }, { status: 201 });
}

/** ?brain=1 public catalog snapshot; else order status by id + token (DB). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("brain") === "1") {
    const { brain } = await loadPrimaryBrain();
    return NextResponse.json({ brain: publicBrain(brain), public: true });
  }
  const db = prisma();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const id = url.searchParams.get("id") ?? "", token = url.searchParams.get("token") ?? "";
  const order = id ? await db.order.findUnique({ where: { id } }).catch(() => null) : null;
  if (!order || !token || !order.statusTokenHash || !safeEqual(sha256(token), order.statusTokenHash))
    return NextResponse.json({ error: "Order not found or link invalid." }, { status: 404 });
  return NextResponse.json({ order: dbOrderView(order as unknown as Record<string, unknown>) });
}

/** Team status change: dashboard session (AGENT+, own workspace) or team key. */
export async function PATCH(req: Request) {
  const rl = rateLimit(`order-patch:${clientIp(req)}`, 30, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const db = prisma();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
  const teamKey = process.env.CBOT_TEAM_DEMO_KEY;
  const keyOk = Boolean(teamKey) && safeEqual(req.headers.get("x-cbot-team-key") ?? "", teamKey!);
  if (!keyOk && !(user && requireRole(user, "AGENT")))
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const body = await readJson(req, 16_000);
  if (!body) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  const id = String(body.id ?? "");
  const next = DB_STATUS[String(body.status ?? "") as PublicOrderStatus];
  if (!id || !next) return NextResponse.json({ error: "Valid id and status needed." }, { status: 400 });
  const order = await db.order.findUnique({ where: { id } }).catch(() => null);
  if (!order || (user && !keyOk && order.workspaceId !== user.workspaceId))
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  if (!NEXT[order.status]?.includes(next))
    return NextResponse.json({ error: `Cannot move ${order.status} → ${next}.` }, { status: 400 });
  const updated = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    const o = await tx.order.update({ where: { id }, data: { status: next } });
    if (next === "CANCELLED") {
      const items = (order.items && typeof order.items === "object" ? order.items : {}) as Record<string, unknown>;
      const lines = Array.isArray(items.lines) ? items.lines as Record<string, unknown>[] : [];
      for (const line of lines)
        await tx.product.updateMany({ where: { workspaceId: order.workspaceId, sku: String(line.sku ?? "") },
          data: { stock: { increment: Number(line.qty) || 0 } } });
    }
    await tx.notification.create({ data: { workspaceId: order.workspaceId, type: "status-change",
      body: `Order ${id} → ${next.toLowerCase()}.` } });
    return o;
  });
  return NextResponse.json({ order: dbOrderView(updated as unknown as Record<string, unknown>),
    note: "Customer status link now shows this status. No message sent." });
}
