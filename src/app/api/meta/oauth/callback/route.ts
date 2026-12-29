import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { sessionTokenFromCookie } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";
import { prisma } from "@/lib/db";
import {
  SELECT_COOKIE, STATE_TTL_MS, encryptPendingPages, exchangeCode, hashToken,
  listManageablePages, oauthConfig, validateState,
} from "@/lib/meta-oauth";

export const dynamic = "force-dynamic";
const back = (req: Request, q: string) => NextResponse.redirect(new URL(`/dashboard/channels?${q}`, req.url));

/**
 * Facebook Login callback. Validates single-use workspace-bound state,
 * exchanges code server-side, lists manageable Pages, stores them encrypted
 * for the picker. Nothing is marked connected here.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("error")) return back(req, "connect=error&reason=facebook_denied");
  const code = url.searchParams.get("code"), state = url.searchParams.get("state");
  if (!code || !state) return back(req, "connect=error&reason=missing_code_or_state");
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
  if (!user || !requireRole(user, "ADMIN")) return back(req, "connect=error&reason=forbidden");
  const cfg = oauthConfig(), db = prisma();
  if (!cfg || !db) return back(req, "connect=error&reason=not_configured");

  const row = await db.oAuthState.findUnique({ where: { stateHash: hashToken(state) } }).catch(() => null);
  const valid = validateState(row, user);
  if (!valid.ok || !row) return back(req, `connect=error&reason=${valid.ok ? "state" : valid.error}`);
  // Single use: claim atomically before exchanging the code.
  const claimed = await db.oAuthState.updateMany({
    where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count !== 1) return back(req, "connect=error&reason=state_reused");

  const exchanged = await exchangeCode(cfg, code);
  if (!exchanged.ok) return back(req, "connect=error&reason=code_exchange_failed");
  const listed = await listManageablePages(cfg, exchanged.data.userToken, undefined, exchanged.data.shortToken);
  if (!listed.ok) {
    console.warn("cbot facebook connect page_list_failed", listed.error);
    return back(req, `connect=error&reason=page_list_failed&detail=${encodeURIComponent(listed.error)}`);
  }
  // Safe diagnostics only: counts + reason codes, never tokens/Page ids.
  console.warn("cbot facebook connect page list", JSON.stringify(listed.data.diagnostics));
  if (!listed.data.pages.length) {
    const detail = Object.keys(listed.data.diagnostics.rejected).join(",") || "accounts_empty";
    return back(req, `connect=error&reason=no_manageable_page&detail=${encodeURIComponent(detail)}`);
  }
  const pending = encryptPendingPages(listed.data.pages);
  if (!pending) return back(req, "connect=error&reason=encryption_unavailable");

  const selection = randomBytes(32).toString("base64url");
  await db.oAuthState.update({ where: { id: row.id }, data: {
    selectionHash: hashToken(selection), pendingPagesEncrypted: pending,
    expiresAt: new Date(Date.now() + STATE_TTL_MS) } });
  const res = back(req, "connect=select");
  res.cookies.set(SELECT_COOKIE, selection, {
    httpOnly: true, sameSite: "lax", path: "/dashboard/channels",
    maxAge: STATE_TTL_MS / 1000, secure: process.env.NODE_ENV === "production" });
  // Picker POST lives under /api, so also scope a second cookie there.
  res.cookies.set(`${SELECT_COOKIE}_api`, selection, {
    httpOnly: true, sameSite: "lax", path: "/api/meta/oauth",
    maxAge: STATE_TTL_MS / 1000, secure: process.env.NODE_ENV === "production" });
  return res;
}
