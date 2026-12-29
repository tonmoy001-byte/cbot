import { NextResponse } from "next/server";
import { primaryWorkspace } from "@/lib/brain-db";
import { prisma } from "@/lib/db";
import { clientIp, rateLimit, readJson } from "@/lib/http-guard";

export const dynamic = "force-dynamic";

/** Public abandoned-cart / stock-notify capture, stored in shop workspace. */
export async function POST(req: Request) {
  const rl = rateLimit(`lead:${clientIp(req)}`, 20, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const db = prisma();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const b = await readJson(req, 16_000);
  if (!b) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const phone = String(b.phone ?? "").replace(/[\s-]/g, "").slice(0, 20);
  if (!/^01[3-9]\d{8}$/.test(phone))
    return NextResponse.json({ error: "Valid BD mobile needed (01XXXXXXXXX)." }, { status: 400 });
  const ws = await primaryWorkspace().catch(() => null);
  if (!ws) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (b.kind === "stock-notify") {
    await db.stockNotify.create({ data: { workspaceId: ws.id, productId: String(b.productId ?? "").slice(0, 80), phone } });
  } else {
    await db.abandonedCart.create({ data: { workspaceId: ws.id, phone, amountBdt: Math.max(0, Math.floor(Number(b.amountBdt) || 0)) } });
  }
  await db.lead.create({ data: { workspaceId: ws.id, phone, source: String(b.kind ?? "website").slice(0, 40),
    interest: String(b.productId ?? "").slice(0, 120) || null } }).catch(() => null);
  return NextResponse.json({ ok: true, note: "Saved. No message sent yet." }, { status: 201 });
}
