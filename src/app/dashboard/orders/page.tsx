import Shell from "@/components/Shell";
import { EmptyState, OrderStatusButtons } from "@/components/RealDashboard";
import { bdtFmt, dashboardSummary, requireDashboardUser, when } from "@/lib/dashboard-data";

export const dynamic = "force-dynamic";

type Line = { productName?: string; sku?: string; variant?: string | null; qty?: number; unitPrice?: number };

export default async function Page() {
  const user = await requireDashboardUser();
  const data = await dashboardSummary(user);
  const orders = data?.orders ?? [];
  return <Shell title="Orders">
    {orders.length === 0
      ? <EmptyState title="No orders yet" body="Real orders from Messenger and your shop page will appear here. Nothing is shown until a customer orders." />
      : <ul className="mt-6 space-y-3">{orders.map((o) => {
          const items = (o.items && typeof o.items === "object" ? o.items : {}) as { lines?: Line[]; source?: string };
          const lines = Array.isArray(items.lines) ? items.lines : [];
          return <li key={o.id} className="rounded-2xl border border-line bg-card p-5 shadow-card">
            <div className="flex flex-wrap items-center gap-3">
              <b className="break-all">{o.id}</b>
              <span className="rounded-full bg-tint px-2.5 py-1 text-xs font-semibold text-moss">
                {o.status === "DRAFT" ? "pending" : o.status.toLowerCase()}</span>
              <span className="text-sm text-muted">{when(o.createdAt)}{items.source ? ` · ${items.source}` : ""}</span>
              <b className="tabular ml-auto">{bdtFmt(o.totalBdt)} COD</b>
            </div>
            <p className="mt-2 text-sm leading-6">
              {lines.length ? lines.map((l) => `${l.productName ?? l.sku ?? "Item"}${l.variant ? ` (${l.variant})` : ""} × ${l.qty ?? 1}`).join(", ") : "Order items"}
            </p>
            <p className="mt-1 text-sm leading-6 text-muted">
              {o.name ?? "Customer"}{o.phone ? ` · ${o.phone}` : ""}{o.address ? ` · ${o.address}` : ""}{o.zone ? ` · ${o.zone}` : ""}
            </p>
            <p className="mt-1 text-[13px] text-muted">
              Subtotal {bdtFmt(o.subtotalBdt)} · delivery {bdtFmt(o.deliveryBdt)} · discount {bdtFmt(o.discountBdt)}
              {o.riskScore ? ` · risk ${o.riskScore} (${o.riskLabel})` : ""}
            </p>
            <div className="mt-3"><OrderStatusButtons id={o.id} status={o.status} /></div>
          </li>;
        })}</ul>}
  </Shell>;
}
