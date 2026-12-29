import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { sessionTokenFromCookie } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";
import { readJson } from "@/lib/http-guard";
import { sha256 } from "@/lib/complete";

export const dynamic = "force-dynamic";

/** Team invites stored in DB (token hashed, shown once). Create = ADMIN+. */
export async function POST(req: Request) {
  const db = prisma();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const body = await readJson(req, 16_000);
  if (!body) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  if (body.action === "create") {
    const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
    if (!user || !requireRole(user, "ADMIN"))
      return NextResponse.json({ error: "unauthorized", detail: "Login with ADMIN role required." }, { status: 401 });
    const email = String(body.email ?? "").trim().toLowerCase();
    const group = String(body.group ?? "support").slice(0, 60);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return NextResponse.json({ error: "valid email required" }, { status: 400 });
    const token = randomBytes(32).toString("base64url");
    await db.teamInvite.create({ data: { workspaceId: user.workspaceId, email, groupName: group,
      tokenHash: sha256(token), expiresAt: new Date(Date.now() + 7 * 86400_000) } });
    return NextResponse.json({ email, group, token,
      note: "Token shown once — share it securely. Nothing was emailed." }, { status: 201 });
  }
  const token = String(body.token ?? "");
  if (!token) return NextResponse.json({ error: "token required" }, { status: 400 });
  const invite = await db.teamInvite.findUnique({ where: { tokenHash: sha256(token) } }).catch(() => null);
  if (!invite || invite.acceptedAt || invite.expiresAt < new Date())
    return NextResponse.json({ error: "Invite invalid, used or expired." }, { status: 400 });
  const member = await db.user.findUnique({ where: { email: invite.email } });
  await db.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.teamInvite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } });
    if (member)
      await tx.membership.upsert({
        where: { userId_workspaceId: { userId: member.id, workspaceId: invite.workspaceId } },
        update: {}, create: { userId: member.id, workspaceId: invite.workspaceId, role: "AGENT" },
      });
  });
  return NextResponse.json({ ok: true, email: invite.email, group: invite.groupName,
    note: member ? "Invite accepted and workspace access granted."
      : "Invite accepted. Register with this email, then ask the owner to add you." });
}
