import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { requireDashboardUser } from "@/lib/dashboard-data";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const db = prisma();
  const workspaceId = user.workspaceId;
  const counts = db ? await Promise.all([db.lead.count({ where: { workspaceId } }), db.booking.count({ where: { workspaceId } }), db.broadcast.count({ where: { workspaceId } }), db.followupEnrollment.count({ where: { workspaceId } })]) : [];
  const rows: [string, number][] = ["Leads", "Bookings", "Broadcasts", "Follow-up enrollments"].map((label, i) => [label, counts[i] ?? 0]);
  const total = rows.reduce((s, [, n]) => s + n, 0);
  return <Shell title="Growth: follow-ups + broadcasts">
    <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">Leads, bookings and broadcasts from your workspace. Sends stay gated until a real provider is connected and the customer is inside the messaging window.</p>
    {total === 0
      ? <EmptyState title="EMPTY_Growth: follow-ups + broadcasts" body="Real leads, bookings and broadcasts will appear here." />
      : <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-card px-5 shadow-card">
          {rows.map(([label, n]) => (
            <li key={label} className="flex items-center justify-between gap-3 py-4 text-sm">
              <span className="text-muted">{label}</span><b className="tabular">{n}</b>
            </li>))}
        </ul>}
  </Shell>;
}
