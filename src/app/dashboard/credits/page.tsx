import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { dashboardSummary, requireDashboardUser, when } from "@/lib/dashboard-data";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const data = await dashboardSummary(user);
  const ledger = data?.account?.ledger ?? [];
  return <Shell title="Credits + usage">
    <section className="mt-6 rounded-2xl border border-line bg-card p-5 shadow-card">
      <p className="text-sm font-medium text-muted">Balance</p>
      <p className="tabular mt-1 text-[32px] font-extrabold leading-none">{data?.account?.balance ?? 0} credits</p>
      <p className="mt-2 text-sm text-muted">
        {data?.account?.trialEndsAt ? `Trial until ${when(data.account.trialEndsAt)}.` : "No trial end date set."}
      </p>
    </section>
    {ledger.length === 0
      ? <EmptyState title="No credit usage yet" body="Real AI reply charges will appear here with balance after each charge." />
      : <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-card px-5 shadow-card">
          {ledger.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <span className="min-w-0 flex-1"><b className="block">{l.note ?? l.type}</b>
              <span className="text-muted">{when(l.createdAt)}</span></span>
              <span className="tabular">{l.credits > 0 ? "+" : ""}{l.credits}</span>
              <span className="tabular text-muted">balance {l.balanceAfter}</span>
            </li>))}
        </ul>}
  </Shell>;
}
