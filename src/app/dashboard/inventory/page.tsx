import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { requireDashboardUser } from "@/lib/dashboard-data";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const db = prisma();
  const workspaceId = user.workspaceId;
  const counts = db ? await Promise.all([db.product.count({ where: { workspaceId } }), db.stockLevel.count({ where: { workspaceId } }), db.supplier.count({ where: { workspaceId } }), db.purchase.count({ where: { workspaceId } }), db.expense.count({ where: { workspaceId } })]) : [];
  const rows: [string, number][] = ["Products", "Stock levels", "Suppliers", "Purchases", "Expenses"].map((label, i) => [label, counts[i] ?? 0]);
  const total = rows.reduce((s, [, n]) => s + n, 0);
  return <Shell title="Inventory">
    <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">Stock from your real product catalog, plus supplier and purchase records.</p>
    {total === 0
      ? <EmptyState title="EMPTY_Inventory" body="Add products first — stock will track from real orders." />
      : <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-card px-5 shadow-card">
          {rows.map(([label, n]) => (
            <li key={label} className="flex items-center justify-between gap-3 py-4 text-sm">
              <span className="text-muted">{label}</span><b className="tabular">{n}</b>
            </li>))}
        </ul>}
  </Shell>;
}
