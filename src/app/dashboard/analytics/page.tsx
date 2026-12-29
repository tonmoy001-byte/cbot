import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { bdtFmt, dashboardSummary, requireDashboardUser } from "@/lib/dashboard-data";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const data = await dashboardSummary(user);
  const orders = data?.orders ?? [], conversations = data?.conversations ?? [];
  const messages = conversations.reduce((s, c) => s + c.messages.length, 0);
  const revenue = orders.filter((o) => o.status !== "CANCELLED").reduce((s, o) => s + o.totalBdt, 0);
  const rows: [string, string][] = [
    ["Conversations", String(conversations.length)],
    ["Messages stored", String(messages)],
    ["Customers", String(data?.customers ?? 0)],
    ["Orders", String(orders.length)],
    ["Order value (excl. cancelled)", bdtFmt(revenue)],
    ["Products", String(data?.products.length ?? 0)],
    ["Credits balance", String(data?.account?.balance ?? 0)],
  ];
  return <Shell title="Analytics">
    {conversations.length === 0 && orders.length === 0
      ? <EmptyState title="No activity yet" body="Analytics are computed from your real conversations and orders only." />
      : <ul className="mt-6 divide-y divide-line rounded-2xl border border-line bg-card px-5 shadow-card">
          {rows.map(([label, value]) => (
            <li key={label} className="flex items-center justify-between gap-3 py-4 text-sm">
              <span className="text-muted">{label}</span><b className="tabular">{value}</b>
            </li>))}
        </ul>}
  </Shell>;
}
