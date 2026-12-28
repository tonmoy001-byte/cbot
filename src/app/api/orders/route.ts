import { NextResponse } from "next/server";
import { seedBrain } from "@/lib/catalog";
import { createPublicOrder, getPublicOrder, orderStore } from "@/lib/orders";

export const dynamic = "force-dynamic";

/** Create pending COD order from public product page. Demo store until DB on. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = createPublicOrder(orderStore(), seedBrain, {
    productId: String(body.productId ?? ""), qty: Number(body.qty) || 1,
    zone: String(body.zone ?? ""), name: String(body.name ?? ""),
    phone: String(body.phone ?? ""), address: String(body.address ?? ""),
    discountReq: Number(body.discountReq) || 0,
  });
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ order: r.order, statusPath: r.statusPath, demo: true,
    note: "Pending — human confirms before dispatch. Nothing charged." }, { status: 201 });
}
/** Customer status link: id + secret token (hash compared server-side). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const order = getPublicOrder(orderStore(), url.searchParams.get("id") ?? "", url.searchParams.get("token") ?? "");
  if (!order) return NextResponse.json({ error: "Order not found or link invalid." }, { status: 404 });
  return NextResponse.json({ order, demo: true });
}
