import Shell from "@/components/Shell";
import { AddProductForm, EmptyState } from "@/components/RealDashboard";
import { bdtFmt, dashboardSummary, requireDashboardUser } from "@/lib/dashboard-data";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const data = await dashboardSummary(user);
  const products = data?.products ?? [];
  return <Shell title="Products">
    <AddProductForm />
    {products.length === 0
      ? <EmptyState title="No products yet" body="Add your first real product above. The assistant will not invent products, prices or stock." />
      : <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-card px-5 shadow-card">
          {products.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-4 text-sm">
              <span className="min-w-0 flex-1"><b className="block truncate">{p.name}</b>
              <span className="text-muted">{p.sku}{p.category ? ` · ${p.category.name}` : ""} · {p.active ? "live" : "draft"}</span></span>
              <span className={p.stock > 0 ? "text-muted" : "font-semibold text-signal"}>{p.stock > 0 ? `stock ${p.stock}` : "out of stock"}</span>
              <b className="tabular">{bdtFmt(p.priceBdt)}</b>
            </li>))}
        </ul>}
  </Shell>;
}
