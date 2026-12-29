import { NextResponse } from "next/server";
import { sessionTokenFromCookie } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";
import { prisma } from "@/lib/db";
import { readJson } from "@/lib/http-guard";
import { invalidateBrain } from "@/lib/brain-db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
  if (!user || !requireRole(user, "VIEWER")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = prisma();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const profile = await db.businessProfile.findUnique({ where: { workspaceId: user.workspaceId } });
  return NextResponse.json({ workspaceName: user.workspaceName, profile });
}

export async function PUT(req: Request) {
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
  if (!user || !requireRole(user, "ADMIN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = prisma();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const b = await readJson(req, 16_000);
  if (!b) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max) || null;
  const name = str(b.name, 120);
  if (name) await db.workspace.update({ where: { id: user.workspaceId }, data: { name } });
  const profile = await db.businessProfile.upsert({
    where: { workspaceId: user.workspaceId },
    update: { type: str(b.type, 80) ?? "Product shop", phone: str(b.phone, 30), address: str(b.address, 300),
      hours: str(b.hours, 120), paymentNote: str(b.paymentNote, 300), description: str(b.description, 1000) },
    create: { workspaceId: user.workspaceId, type: str(b.type, 80) ?? "Product shop", phone: str(b.phone, 30),
      address: str(b.address, 300), hours: str(b.hours, 120), paymentNote: str(b.paymentNote, 300),
      description: str(b.description, 1000) },
  });
  invalidateBrain(user.workspaceId);
  return NextResponse.json({ ok: true, profile });
}
