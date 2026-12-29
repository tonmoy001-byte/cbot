import { NextResponse } from "next/server";
import { sessionTokenFromCookie } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { oauthConfig, unsubscribePage } from "@/lib/meta-oauth";

export const dynamic = "force-dynamic";

/** Disconnect own workspace Page: unsubscribe best-effort, wipe token. */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return NextResponse.json({ error: "bad_origin" }, { status: 403 });
  const back = (q: string) => NextResponse.redirect(new URL(`/dashboard/channels?${q}`, req.url), 303);
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
  if (!user || !requireRole(user, "ADMIN")) return back("connect=error&reason=forbidden");
  const db = prisma();
  if (!db) return back("connect=error&reason=not_configured");
  const form = await req.formData().catch(() => null);
  const channelId = String(form?.get("channelId") ?? "");
  // Workspace always from session: another tenant's channel is invisible.
  const channel = await db.channel.findFirst({
    where: { id: channelId, workspaceId: user.workspaceId, type: "MESSENGER" } });
  if (!channel) return back("connect=error&reason=channel_not_found");
  const cfg = oauthConfig();
  const token = decryptSecret(channel.tokenEncrypted);
  let unsubscribed = false;
  if (cfg && token) unsubscribed = await unsubscribePage(cfg, channel.externalId, token);
  await db.channel.update({ where: { id: channel.id }, data: {
    status: "disconnected", tokenEncrypted: null, tokenRef: null,
    aiEnabled: false, disconnectedAt: new Date() } });
  console.info(JSON.stringify({ event: "facebook_page_disconnected", pageId: channel.externalId, unsubscribed }));
  return back(unsubscribed ? "connect=disconnected" : "connect=disconnected_local");
}
