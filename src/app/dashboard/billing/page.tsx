import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { requireDashboardUser } from "@/lib/dashboard-data";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const db = prisma();
  const workspaceId = user.workspaceId;
  const counts = db ? await Promise.all([db.creditAccount.count({ where: { workspaceId } }), db.topupOrder.count({ where: { workspaceId } }), db.paymentLink.count({ where: { workspaceId } })]) : [];
  const rows: [string, number][] = ["Credit balance records", "Top-up orders", "Payment links"].map((label, i) => [label, counts[i] ?? 0]);
  const total = rows.reduce((s, [, n]) => s + n, 0);
  return <Shell title="Billing + top-up">
    <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">Credits and top-up orders from your workspace. Online payment is only shown as paid after provider verification — never faked.</p>
    {total === 0
      ? <EmptyState title="EMPTY_Billing + top-up" body="Top-ups and payment links will appear here after real payment setup." />
      : <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-card px-5 shadow-card">
          {rows.map(([label, n]) => (
            <li key={label} className="flex items-center justify-between gap-3 py-4 text-sm">
              <span className="text-muted">{label}</span><b className="tabular">{n}</b>
            </li>))}
        </ul>}
  </Shell>;
}
