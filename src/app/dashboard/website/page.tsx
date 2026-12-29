import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { requireDashboardUser } from "@/lib/dashboard-data";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const db = prisma();
  const workspaceId = user.workspaceId;
  const counts = db ? await Promise.all([db.product.count({ where: { workspaceId, active: true } }), db.widgetMessage.count({ where: { workspaceId } }), db.abandonedCart.count({ where: { workspaceId } }), db.stockNotify.count({ where: { workspaceId } })]) : [];
  const rows: [string, number][] = ["Products in shop", "Widget messages", "Abandoned carts", "Stock notifications"].map((label, i) => [label, counts[i] ?? 0]);
  const total = rows.reduce((s, [, n]) => s + n, 0);
  return <Shell title="Website widget + shop">
    <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">Your public shop reads the same real catalog as Messenger. Widget messages are stored per workspace.</p>
    {total === 0
      ? <EmptyState title="EMPTY_Website widget + shop" body="Add products to publish them on your shop page." />
      : <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-card px-5 shadow-card">
          {rows.map(([label, n]) => (
            <li key={label} className="flex items-center justify-between gap-3 py-4 text-sm">
              <span className="text-muted">{label}</span><b className="tabular">{n}</b>
            </li>))}
        </ul>}
  </Shell>;
}
