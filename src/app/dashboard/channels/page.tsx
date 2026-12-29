import Shell from "@/components/Shell";
import { dashboardSummary, requireDashboardUser } from "@/lib/dashboard-data";
import { defaultCommentRules, getMetaConfig, metaHealth } from "@/lib/meta";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const data = await dashboardSummary(user);
  const channels = data?.channels ?? [];
  const health = metaHealth(getMetaConfig());
  const rows: [string, boolean, string][] = [
    ["META_WEBHOOK_VERIFY_TOKEN", health.webhookVerifyTokenSet, "Webhook handshake token you invent and paste in Meta app + env"],
    ["META_APP_SECRET", health.appSecretSet, "Validates X-Hub-Signature-256 on every webhook POST"],
    ["PAGE_ACCESS_TOKEN", health.pageAccessTokenSet, "Page token for sending replies — user-only, secure env entry"],
    ["META_PAGE_ID", health.pageIdSet, "Connected Facebook Page id"],
  ];
  return <Shell title="Channels">
    <section className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <article className="min-w-0 rounded-3xl border border-line bg-card p-6">
        <p className="text-sm font-semibold text-muted">Facebook Messenger</p>
        <h2 className="mt-2 text-2xl font-black">{health.status === "not_connected" ? "Not connected" : "Token present — unverified"}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">{health.note} Phase 3 code is ready and fail-closed: without keys, sends return <code>not_configured</code> and the webhook rejects unsigned posts. Conversations appear in Inbox after Meta delivers them.</p>
        <ul className="mt-4 space-y-2">
          {rows.map(([name, set, why]) => <li key={name} className="rounded-xl bg-paper px-3 py-2 text-sm">
            <span className="flex flex-wrap justify-between gap-2"><code className="break-all font-semibold">{name}</code><b>{set ? "Set in env" : "Not set"}</b></span>
            <span className="mt-1 block text-muted">{why}</span></li>)}
        </ul>
        <p className="mt-4 break-all text-sm text-muted">Webhook URL: <code>/api/meta/webhook</code> on your deployed domain · Health: <code>/api/meta/health</code></p>
      </article>
      <article className="min-w-0 rounded-3xl border border-line bg-card p-6">
        <h2 className="text-xl font-bold">Connect steps (owner only)</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6">
          <li>Create a Meta app (Business type) and add Messenger product.</li>
          <li>Connect your Facebook Page, generate Page access token.</li>
          <li>Set webhook callback to your domain + <code>/api/meta/webhook</code>, subscribe to messages, messaging_postbacks, feed.</li>
          <li>Put values in server env only — never in chat, never in git. Names are in <code>.env.example</code>.</li>
          <li>Request app review permissions: pages_messaging, pages_manage_metadata, pages_read_engagement, pages_manage_engagement.</li>
          <li>Full guide: <code>docs/meta-setup.md</code> in the repo.</li>
        </ol>
        <p className="mt-3 text-sm text-muted">24h rule enforced in code: standard replies outside Meta&apos;s 24-hour window are blocked as <code>window_expired</code>.</p>
      </article>
    </section>
    <section className="mt-4 rounded-3xl border border-line bg-card p-6">
      <h2 className="text-xl font-bold">Connected channels ({channels.length})</h2>
      {channels.length === 0
        ? <p className="mt-2 text-sm text-muted">No channel row yet. It is created when the first Messenger message arrives for your Page.</p>
        : <ul className="mt-3 space-y-2 text-sm">{channels.map((c) => (
            <li key={c.id} className="rounded-xl bg-paper px-3 py-2">
              <b>{c.type}</b> · Page {c.externalId} · AI {c.aiEnabled ? "on" : "off"} · wait {c.waitSeconds}s
            </li>))}</ul>}
    </section>
    <section id="comments" className="mt-4 rounded-3xl border border-line bg-card p-6">
      <h2 className="text-xl font-bold">Facebook comments automation (gated)</h2>
      <p className="mt-2 text-sm leading-6 text-muted">Logic is built and tested; actions run only with a Page token. Keyword comments ({defaultCommentRules.keywordPrivate.join(", ")}) get a private reply, spam words get hidden, others get a public auto-reply with AI disclosure.</p>
      <ul className="mt-3 space-y-2 text-sm">
        <li className="rounded-xl bg-paper px-3 py-2"><b>Auto-reply:</b> {defaultCommentRules.autoReplyText}</li>
        <li className="rounded-xl bg-paper px-3 py-2"><b>Private reply:</b> {defaultCommentRules.privateText}</li>
      </ul>
    </section>
  </Shell>;
}
