import { NextResponse } from "next/server";
import { sessionTokenFromCookie } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Shell header data: real workspace/user/credits/notifications, tenant-scoped. */
export async function GET(req: Request) {
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
  if (!requireRole(user, "VIEWER") || !user)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = prisma();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const [account, openNotifications, announcements] = await Promise.all([
    db.creditAccount.findUnique({ where: { workspaceId: user.workspaceId } }),
    db.notification.count({ where: { workspaceId: user.workspaceId, doneAt: null } }),
    db.announcement.findMany({ where: { workspaceId: user.workspaceId, active: true },
      orderBy: { createdAt: "desc" }, take: 5,
      select: { id: true, title: true, body: true, kind: true } }),
  ]);
  return NextResponse.json({
    user: { name: user.name, email: user.email, role: user.role },
    workspace: { name: user.workspaceName, slug: user.workspaceSlug },
    credits: account?.balance ?? 0,
    trialEndsAt: account?.trialEndsAt ?? null,
    openNotifications, announcements,
  });
}
