import { NextResponse } from "next/server";
import { sessionTokenFromCookie } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import {
  OAUTH_SCOPES, SELECT_COOKIE, decryptPendingPages, hashToken, oauthConfig,
  pageClaimDecision, subscribePage,
} from "@/lib/meta-oauth";

export const dynamic = "force-dynamic";
function cookieValue(header: string | null, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name && rest.length) return rest.join("=");
  }
  return null;
}
const back = (req: Request, q: string) => {
  const res = NextResponse.redirect(new URL(`/dashboard/channels?${q}`, req.url), 303);
  res.cookies.set(SELECT_COOKIE, "", { httpOnly: true, path: "/dashboard/channels", maxAge: 0 });
  res.cookies.set(`${SELECT_COOKIE}_api`, "", { httpOnly: true, path: "/api/meta/oauth", maxAge: 0 });
  return res;
};

/** Confirm chosen Page: subscribe webhook first, only then mark connected. */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return NextResponse.json({ error: "bad_origin" }, { status: 403 });
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
  if (!user || !requireRole(user, "ADMIN")) return back(req, "connect=error&reason=forbidden");
  const cfg = oauthConfig(), db = prisma();
  if (!cfg || !db) return back(req, "connect=error&reason=not_configured");
  const selection = cookieValue(req.headers.get("cookie"), `${SELECT_COOKIE}_api`);
  if (!selection) return back(req, "connect=error&reason=selection_expired");
  const row = await db.oAuthState.findUnique({ where: { selectionHash: hashToken(selection) } }).catch(() => null);
  if (!row || row.userId !== user.userId || row.workspaceId !== user.workspaceId || row.expiresAt < new Date())
    return back(req, "connect=error&reason=selection_expired");
  const pages = decryptPendingPages(row.pendingPagesEncrypted);
  const form = await req.formData().catch(() => null);
  const pageId = String(form?.get("pageId") ?? "");
  const page = pages?.find((p) => p.id === pageId);
  if (!page) return back(req, "connect=error&reason=page_not_in_selection");

  const existing = await db.channel.findFirst({ where: { type: "MESSENGER", externalId: page.id } });
  if (pageClaimDecision(existing, user.workspaceId) === "conflict")
    return back(req, "connect=error&reason=page_already_connected_elsewhere");

  const subscribed = await subscribePage(cfg, page);
  if (!subscribed.ok) return back(req, "connect=error&reason=webhook_subscribe_failed");
  const tokenEncrypted = encryptSecret(page.accessToken);
  if (!tokenEncrypted) return back(req, "connect=error&reason=encryption_unavailable");

  try {
    if (existing && existing.workspaceId === user.workspaceId) {
      await db.channel.update({ where: { id: existing.id }, data: {
        displayName: page.name, status: "connected", tokenEncrypted, tokenRef: null,
        aiEnabled: true, scopes: [...OAUTH_SCOPES] as unknown as object,
        connectedAt: new Date(), disconnectedAt: null } });
    } else {
      // A disconnected row in another workspace keeps its history; the
      // partial unique index only guards connected rows.
      await db.channel.create({ data: {
        workspaceId: user.workspaceId, type: "MESSENGER", externalId: page.id,
        displayName: page.name, status: "connected", tokenEncrypted, aiEnabled: true,
        waitSeconds: 4, scopes: [...OAUTH_SCOPES] as unknown as object, connectedAt: new Date() } });
    }
  } catch {
    return back(req, "connect=error&reason=page_already_connected_elsewhere");
  }
  await db.oAuthState.delete({ where: { id: row.id } }).catch(() => null);
  console.info(JSON.stringify({ event: "facebook_page_connected", pageId: page.id, workspaceId: user.workspaceId }));
  return back(req, "connect=done");
}
