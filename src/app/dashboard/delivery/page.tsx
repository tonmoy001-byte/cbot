import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { bdtFmt, requireDashboardUser } from "@/lib/dashboard-data";
import { loadBrain } from "@/lib/brain-db";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const brain = await loadBrain(user.workspaceId);
  return <Shell title="Delivery + offers">
    <section className="mt-6 grid gap-4 lg:grid-cols-2">
      <article className="rounded-2xl border border-line bg-card p-5 shadow-card">
        <h2 className="text-lg font-bold">Delivery rules ({brain.delivery.length})</h2>
        {brain.delivery.length === 0
          ? <p className="mt-2 text-sm leading-6 text-muted">No delivery rules yet. Orders will ask for zone and confirm charge later — no invented charge.</p>
          : <ul className="mt-3 divide-y divide-line">{brain.delivery.map((d) => (
              <li key={d.id} className="flex justify-between gap-3 py-3 text-sm">
                <span><b className="block">{d.zone}</b><span className="text-muted">{d.eta}</span></span>
                <b className="tabular">{bdtFmt(d.chargeBdt)}{d.freeAboveBdt ? ` · free above ${bdtFmt(d.freeAboveBdt)}` : ""}</b>
              </li>))}</ul>}
      </article>
      <article className="rounded-2xl border border-line bg-card p-5 shadow-card">
        <h2 className="text-lg font-bold">Offers ({brain.offers.length})</h2>
        {brain.offers.length === 0
          ? <p className="mt-2 text-sm leading-6 text-muted">No offers yet. Discounts are never invented.</p>
          : <ul className="mt-3 divide-y divide-line">{brain.offers.map((o) => (
              <li key={o.id} className="flex justify-between gap-3 py-3 text-sm">
                <b>{o.code}</b><span className="text-muted">max {bdtFmt(o.maxDiscountBdt)} · {o.active ? "active" : "off"}</span>
              </li>))}</ul>}
      </article>
    </section>
    {brain.delivery.length === 0 && <EmptyState title="Set delivery zones" body="Add Dhaka / outside Dhaka charges and ETA so totals are exact." />}
  </Shell>;
}
