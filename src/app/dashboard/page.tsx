import Link from "next/link";
import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { bdtFmt, dashboardSummary, requireDashboardUser, when } from "@/lib/dashboard-data";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const data = await dashboardSummary(user);
  const orders = data?.orders ?? [], conversations = data?.conversations ?? [], products = data?.products ?? [];
  const revenue = orders.filter((o) => o.status !== "CANCELLED").reduce((s, o) => s + o.totalBdt, 0);
  const kpis = [
    { label: "Orders", value: String(orders.length), sub: `${orders.filter((o) => o.status === "DRAFT").length} pending confirmation` },
    { label: "Order value", value: bdtFmt(revenue), sub: "excluding cancelled" },
    { label: "Conversations", value: String(conversations.length), sub: `${data?.customers ?? 0} customers` },
    { label: "Credits", value: String(data?.account?.balance ?? 0), sub: data?.account?.trialEndsAt ? `trial until ${when(data.account.trialEndsAt)}` : "no trial end set" },
  ];
  return <Shell title="Overview">
    <section className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Key numbers">
      {kpis.map((k) => (
        <article key={k.label} className="rounded-2xl border border-line bg-card p-5 shadow-card">
          <p className="text-sm font-medium text-muted">{k.label}</p>
          <p className="tabular mt-1 break-words text-[22px] font-extrabold leading-none tracking-tight sm:text-[28px]">{k.value}</p>
          <p className="mt-2 text-[13px] text-muted">{k.sub}</p>
        </article>
      ))}
    </section>
    <section className="mt-4 grid gap-4 lg:grid-cols-2">
      <article className="rounded-2xl border border-line bg-card p-5 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">Latest orders</h2>
          <Link href="/dashboard/orders" className="text-sm font-semibold text-moss">All orders</Link>
        </div>
        {orders.length === 0
          ? <p className="mt-3 text-sm leading-6 text-muted">No orders yet. Orders from Messenger and your shop page will appear here.</p>
          : <ul className="mt-3 divide-y divide-line">{orders.slice(0, 5).map((o) => (
              <li key={o.id} className="flex items-center gap-3 py-3 text-sm">
                <span className="min-w-0 flex-1"><b className="block truncate">{o.id}</b>
                <span className="text-muted">{o.name ?? "Customer"} · {when(o.createdAt)}</span></span>
                <span className="rounded-full bg-paper px-2 py-1 text-xs font-semibold">{o.status === "DRAFT" ? "pending" : o.status.toLowerCase()}</span>
                <b className="tabular">{bdtFmt(o.totalBdt)}</b>
              </li>))}</ul>}
      </article>
      <article className="rounded-2xl border border-line bg-card p-5 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">Catalog</h2>
          <Link href="/dashboard/products" className="text-sm font-semibold text-moss">Manage products</Link>
        </div>
        {products.length === 0
          ? <p className="mt-3 text-sm leading-6 text-muted">No products yet. Add your real products so the assistant can answer price and stock.</p>
          : <ul className="mt-3 divide-y divide-line">{products.slice(0, 5).map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-3 text-sm">
                <span className="min-w-0 flex-1"><b className="block truncate">{p.name}</b>
                <span className="text-muted">{p.sku} · stock {p.stock}</span></span>
                <b className="tabular">{bdtFmt(p.priceBdt)}</b>
              </li>))}</ul>}
      </article>
    </section>
    {conversations.length === 0 && products.length === 0 && (
      <EmptyState title="Start with your real catalog" body="Add products and delivery rules, then message your connected Page. Conversations and orders will show here automatically."
        href="/dashboard/products" cta="Add products" />
    )}
  </Shell>;
}
