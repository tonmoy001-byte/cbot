import Shell from "@/components/Shell";
import { cookies } from "next/headers";
import { dashboardSummary, requireDashboardUser } from "@/lib/dashboard-data";
import { defaultCommentRules } from "@/lib/meta";
import { OAUTH_SCOPES, SELECT_COOKIE, decryptPendingPages, hashToken, oauthConfig, oauthConfigMissing, publicPendingPages } from "@/lib/meta-oauth";
import { prisma } from "@/lib/db";
import { roleAtLeast } from "@/lib/auth";

export const dynamic = "force-dynamic";

const REASONS: Record<string, string> = {
  forbidden: "Only workspace owner/admin can connect a Page.",
  not_configured: "Facebook connect is not configured on the server yet (Meta app or encryption key missing).",
  facebook_denied: "Facebook login was cancelled or denied. Nothing was connected.",
  missing_code_or_state: "Facebook returned without a code. Try again.",
  state_not_found: "Connect link expired or invalid. Start again.",
  state_reused: "That connect link was already used. Start again.",
  state_expired: "Connect link expired. Start again.",
  state_tenant_mismatch: "Connect link belongs to another account/workspace. Start again from this workspace.",
  code_exchange_failed: "Facebook code exchange failed. Check the redirect URI in Meta app settings, then try again.",
  page_list_failed: "Could not list your Pages from Facebook. Try again.",
  no_manageable_page: "No Page found with Messenger access for cbot. Select your Page in the Facebook dialog and allow Page messaging, then try again.",
  encryption_unavailable: "Server encryption key missing, so the Page token cannot be stored safely. Nothing was connected.",
  selection_expired: "Page selection expired. Connect again.",
  page_not_in_selection: "That Page was not in your Facebook selection.",
  page_already_connected_elsewhere: "This Page is already connected to another cbot workspace. Disconnect it there first.",
  webhook_subscribe_failed: "Facebook webhook subscription failed, so the Page was not marked connected. Check Page permissions and try again.",
  channel_not_found: "Channel not found in this workspace.",
};

export default async function Page({ searchParams }: { searchParams: Promise<{ connect?: string; reason?: string; detail?: string }> }) {
  const user = await requireDashboardUser();
  const data = await dashboardSummary(user);
  const channels = (data?.channels ?? []).filter((c) => c.type === "MESSENGER");
  const connected = channels.filter((c) => c.status === "connected");
  const { connect, reason, detail } = await searchParams;
  const safeDetail = detail && /^[a-z0-9_,-]+$/i.test(detail) ? detail.slice(0, 160) : null;
  const canConnect = roleAtLeast(user.role, "ADMIN");
  const configured = Boolean(oauthConfig());

  let pending: { id: string; name: string }[] = [];
  if (connect === "select") {
    const selection = (await cookies()).get(SELECT_COOKIE)?.value;
    const db = prisma();
    if (selection && db) {
      const row = await db.oAuthState.findUnique({ where: { selectionHash: hashToken(selection) } }).catch(() => null);
      if (row && row.userId === user.userId && row.workspaceId === user.workspaceId && row.expiresAt > new Date())
        pending = publicPendingPages(decryptPendingPages(row.pendingPagesEncrypted) ?? []);
    }
  }

  return <Shell title="Channels">
    {connect === "done" && <p className="mt-6 rounded-2xl border border-line bg-tint px-4 py-3 text-sm font-semibold" role="status">Facebook Page connected. Messenger replies will use this Page.</p>}
    {connect === "disconnected" && <p className="mt-6 rounded-2xl border border-line bg-tint px-4 py-3 text-sm font-semibold" role="status">Page disconnected and webhook unsubscribed.</p>}
    {connect === "disconnected_local" && <p className="mt-6 rounded-2xl border border-line bg-tint-warm px-4 py-3 text-sm font-semibold" role="status">Page disconnected in cbot and token wiped. Facebook unsubscribe was not confirmed; check Meta app webhook subscriptions if messages still arrive.</p>}
    {connect === "error" && <p className="mt-6 rounded-2xl border border-line bg-tint-warm px-4 py-3 text-sm font-semibold" role="alert">{REASONS[reason ?? ""] ?? "Facebook connect failed. Nothing was connected."}{safeDetail ? ` (${safeDetail})` : ""}</p>}

    <section className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <article className="min-w-0 rounded-3xl border border-line bg-card p-6">
        <p className="text-sm font-semibold text-muted">Facebook Messenger</p>
        <h2 className="mt-2 text-2xl font-black">{connected.length ? `${connected.length} Page${connected.length > 1 ? "s" : ""} connected` : "Connect your Facebook Page"}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          Log in with Facebook, choose your Page, and cbot answers Messenger customers from your catalog.
          We ask only for Page messaging permissions, not business, Instagram, or comment access.
        </p>
        {canConnect
          ? configured
            ? <a href="/api/meta/oauth/start" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-moss px-5 py-2.5 text-sm font-bold text-white hover:bg-moss-deep">Connect Facebook Page</a>
            : <p className="mt-5 text-sm font-semibold text-danger">Server not configured for Facebook connect yet. Missing/invalid env: {oauthConfigMissing().join(", ") || "unknown"} (docs/facebook-connect.md).</p>
          : <p className="mt-5 text-sm text-muted">Ask a workspace owner/admin to connect the Page.</p>}
        <p className="mt-4 text-sm leading-6 text-muted">Until Meta App Review is approved, only app admins/testers can connect and message through the app. Public shop owners work after review and publish.</p>
      </article>

      <article className="min-w-0 rounded-3xl border border-line bg-card p-6">
        <h2 className="text-xl font-bold">Permissions we request</h2>
        <ul className="mt-3 space-y-2 text-sm leading-6">
          <li className="rounded-xl bg-paper px-3 py-2"><code className="font-semibold">pages_show_list</code> — list Pages you manage so you can pick one.</li>
          <li className="rounded-xl bg-paper px-3 py-2"><code className="font-semibold">pages_messaging</code> — receive and reply to Messenger customers.</li>
          <li className="rounded-xl bg-paper px-3 py-2"><code className="font-semibold">pages_manage_metadata</code> — subscribe the Page to cbot webhooks.</li>
          <li className="rounded-xl bg-paper px-3 py-2"><code className="font-semibold">business_management</code> — find Pages held in a business portfolio (they never appear in the personal Page list).</li>
        </ul>
        <p className="mt-3 text-sm text-muted">No Instagram, posting, or ads access. Disconnect any time below; the stored Page token is wiped.</p>
      </article>
    </section>

    {connect === "select" && (
      <section className="mt-4 rounded-3xl border border-line bg-card p-6" aria-label="Choose Facebook Page">
        <h2 className="text-xl font-bold">Choose the Page to connect</h2>
        {pending.length === 0
          ? <p className="mt-2 text-sm text-muted">Selection expired. <a className="font-semibold text-moss-deep underline" href="/api/meta/oauth/start">Connect again</a>.</p>
          : <ul className="mt-3 space-y-2">{pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-paper px-4 py-3">
                <span className="min-w-0"><b className="block truncate">{p.name}</b><span className="text-sm text-muted">Page ID {p.id}</span></span>
                <form method="post" action="/api/meta/oauth/select">
                  <input type="hidden" name="pageId" value={p.id} />
                  <button type="submit" className="min-h-11 rounded-xl bg-moss px-4 py-2 text-sm font-bold text-white hover:bg-moss-deep">Connect this Page</button>
                </form>
              </li>))}</ul>}
      </section>
    )}

    <section className="mt-4 rounded-3xl border border-line bg-card p-6">
      <h2 className="text-xl font-bold">Connected Pages ({connected.length})</h2>
      {channels.length === 0
        ? <p className="mt-2 text-sm text-muted">No Facebook Page connected to this workspace yet.</p>
        : <ul className="mt-3 space-y-2 text-sm">{channels.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-paper px-4 py-3">
              <span className="min-w-0">
                <b className="block truncate">{c.displayName ?? "Facebook Page"}</b>
                <span className="text-muted">Page ID {c.externalId} · {c.status} · AI {c.aiEnabled ? "on" : "off"}</span>
              </span>
              {c.status === "connected" && canConnect && (
                <form method="post" action="/api/meta/oauth/disconnect">
                  <input type="hidden" name="channelId" value={c.id} />
                  <button type="submit" className="min-h-11 rounded-xl border border-line bg-card px-4 py-2 text-sm font-bold hover:bg-paper">Disconnect</button>
                </form>)}
            </li>))}</ul>}
      <p className="mt-3 text-sm text-muted">Scopes: {OAUTH_SCOPES.join(", ")}. One Page can belong to only one cbot workspace.</p>
    </section>

    <section id="comments" className="mt-4 rounded-3xl border border-line bg-card p-6">
      <h2 className="text-xl font-bold">Facebook comments automation</h2>
      <p className="mt-2 text-sm leading-6 text-muted">Paused for Facebook-connected Pages: Meta rejected the comment (engagement) permissions as invalid for this app, so cbot does not request them and cannot read, hide, or reply to Page comments yet. Messenger automation is unaffected. Comment rules ({defaultCommentRules.keywordPrivate.join(", ")}) will only run after Meta supports and approves engagement access.</p>
    </section>
  </Shell>;
}
