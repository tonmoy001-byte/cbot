import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { requireDashboardUser } from "@/lib/dashboard-data";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const db = prisma();
  const workspaceId = user.workspaceId;
  const counts = db ? await Promise.all([db.sequence.count({ where: { workspaceId } }), db.sequenceStep.count({ where: { sequence: { workspaceId } } })]) : [];
  const rows: [string, number][] = ["Welcome sequences", "Sequence steps"].map((label, i) => [label, counts[i] ?? 0]);
  const total = rows.reduce((s, [, n]) => s + n, 0);
  return <Shell title="Welcome sequence">
    <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">First-message welcome steps for your workspace. Product cards use your real live products only.</p>
    {total === 0
      ? <EmptyState title="EMPTY_Welcome sequence" body="The default greeting runs until you save your own sequence." />
      : <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-card px-5 shadow-card">
          {rows.map(([label, n]) => (
            <li key={label} className="flex items-center justify-between gap-3 py-4 text-sm">
              <span className="text-muted">{label}</span><b className="tabular">{n}</b>
            </li>))}
        </ul>}
  </Shell>;
}
