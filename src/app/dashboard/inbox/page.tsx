import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { dashboardSummary, requireDashboardUser, when } from "@/lib/dashboard-data";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const data = await dashboardSummary(user);
  const conversations = data?.conversations ?? [];
  return <Shell title="Inbox">
    {conversations.length === 0
      ? <EmptyState title="No conversations yet" body="When a customer messages your connected Page, the conversation will appear here." href="/dashboard/channels" cta="Check channels" />
      : <ul className="mt-6 space-y-3">{conversations.map((c) => (
          <li key={c.id} className="rounded-2xl border border-line bg-card p-5 shadow-card">
            <div className="flex flex-wrap items-center gap-3">
              <b>{c.customer.name ?? "Customer"}</b>
              <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-semibold">{c.channel.type.toLowerCase()}</span>
              <span className="rounded-full bg-tint px-2.5 py-1 text-xs font-semibold text-moss">{c.mode === "AI" ? "AI replying" : "human"}</span>
              <span className="text-sm text-muted">{when(c.updatedAt)}</span>
            </div>
            {c.handoverReason && <p className="mt-2 text-sm text-signal">Handover: {c.handoverReason}</p>}
            <div className="mt-3 space-y-2">
              {c.messages.length === 0 && <p className="text-sm text-muted">No messages stored for this conversation.</p>}
              {c.messages.map((m) => (
                <p key={m.id} className={`max-w-[86%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-6 ${
                  m.direction === "outbound" ? "ml-auto rounded-br-md bg-moss text-white" : "rounded-bl-md bg-paper"}`}>
                  {m.body ?? m.transcript ?? `[${m.type}]`}
                  <span className={`mt-1 block text-[11px] ${m.direction === "outbound" ? "text-white/70" : "text-muted"}`}>{when(m.createdAt)}</span>
                </p>
              ))}
            </div>
          </li>))}</ul>}
  </Shell>;
}
