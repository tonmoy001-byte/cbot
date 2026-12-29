import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { dashboardSummary, requireDashboardUser, when } from "@/lib/dashboard-data";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const data = await dashboardSummary(user);
  const notifications = data?.notifications ?? [], activity = data?.activity ?? [];
  return <Shell title="Operations">
    <section id="queue" className="mt-6 rounded-2xl border border-line bg-card p-5 shadow-card">
      <h2 className="text-lg font-bold">Notifications ({notifications.filter((n) => !n.doneAt).length} open)</h2>
      {notifications.length === 0
        ? <p className="mt-2 text-sm text-muted">No notifications yet. New orders and status changes will appear here.</p>
        : <ul className="mt-3 divide-y divide-line">{notifications.map((n) => (
            <li key={n.id} className="py-3 text-sm"><span className="block">{n.body}</span>
            <span className="text-muted">{n.type} · {when(n.createdAt)}{n.doneAt ? " · done" : ""}</span></li>))}</ul>}
    </section>
    <section className="mt-4 rounded-2xl border border-line bg-card p-5 shadow-card">
      <h2 className="text-lg font-bold">Activity</h2>
      {activity.length === 0
        ? <p className="mt-2 text-sm text-muted">No activity recorded yet.</p>
        : <ul className="mt-3 divide-y divide-line">{activity.map((a) => (
            <li key={a.id} className="py-3 text-sm"><span className="block">{a.body}</span>
            <span className="text-muted">{a.type} · {when(a.createdAt)}</span></li>))}</ul>}
    </section>
    {notifications.length === 0 && activity.length === 0 && (
      <EmptyState title="Nothing needs attention" body="Real order and handover alerts will queue here." />)}
  </Shell>;
}
