import { NextResponse } from "next/server";
import { sessionTokenFromCookie } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";
import { prisma } from "@/lib/db";
import { dialogUrl, newState, oauthConfig } from "@/lib/meta-oauth";

export const dynamic = "force-dynamic";

/** Start Facebook Login connect. ADMIN/OWNER of the session workspace only. */
export async function GET(req: Request) {
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
  if (!user) return NextResponse.redirect(new URL("/login", req.url));
  if (!requireRole(user, "ADMIN"))
    return NextResponse.redirect(new URL("/dashboard/channels?connect=error&reason=forbidden", req.url));
  const cfg = oauthConfig(), db = prisma();
  if (!cfg || !db)
    return NextResponse.redirect(new URL("/dashboard/channels?connect=error&reason=not_configured", req.url));
  const { state, stateHash, expiresAt } = newState();
  await db.oAuthState.deleteMany({ where: { workspaceId: user.workspaceId, expiresAt: { lt: new Date() } } }).catch(() => null);
  await db.oAuthState.create({ data: { stateHash, workspaceId: user.workspaceId, userId: user.userId, expiresAt } });
  return NextResponse.redirect(dialogUrl(cfg, state));
}
