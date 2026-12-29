"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function EmptyState({ title, body, href, cta }: { title: string; body: string; href?: string; cta?: string }) {
  return (
    <div className="mt-4 rounded-2xl border border-dashed border-line bg-card px-5 py-10 text-center">
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">{body}</p>
      {href && cta && <a href={href} className="mt-4 inline-block rounded-full bg-moss px-5 py-2.5 text-sm font-semibold text-white">{cta}</a>}
    </div>
  );
}

export function AddProductForm() {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setMsg("");
    const res = await fetch("/api/dashboard/products", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(f.entries())),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg(data.error ?? "Could not add product."); return; }
    e.currentTarget.reset();
    setMsg(`Added ${data.product?.name ?? "product"}.`);
    router.refresh();
  }
  const input = "mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2.5 text-sm";
  return (
    <form onSubmit={submit} className="mt-4 rounded-2xl border border-line bg-card p-5 shadow-card">
      <h2 className="text-lg font-bold">Add product</h2>
      <p className="mt-1 text-sm text-muted">Saved to your workspace. The assistant and shop only use products you add here.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-sm font-semibold">Name<input name="name" required className={input} placeholder="Product name" /></label>
        <label className="text-sm font-semibold">SKU / code<input name="sku" required className={input} placeholder="ABC-001" /></label>
        <label className="text-sm font-semibold">Category<input name="category" required className={input} placeholder="Category" /></label>
        <label className="text-sm font-semibold">Price (BDT)<input name="priceBdt" required type="number" min="1" step="1" className={input} /></label>
        <label className="text-sm font-semibold">Stock<input name="stock" required type="number" min="0" step="1" className={input} /></label>
        <label className="text-sm font-semibold">Photo URL (https, optional)<input name="imageUrl" type="url" className={input} placeholder="https://…" /></label>
        <label className="text-sm font-semibold sm:col-span-2">Aliases customers may type (comma separated)<input name="aliases" className={input} placeholder="alias 1, alias 2" /></label>
        <label className="text-sm font-semibold">Description<input name="description" className={input} /></label>
      </div>
      <button disabled={busy} className="mt-4 rounded-full bg-moss px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
        {busy ? "Saving…" : "Add product"}
      </button>
      {msg && <p className="mt-3 text-sm text-muted" role="status">{msg}</p>}
    </form>
  );
}

const NEXT_LABEL: Record<string, [string, string][]> = {
  DRAFT: [["confirmed", "Confirm"], ["cancelled", "Cancel"]],
  CONFIRMED: [["shipped", "Mark shipped"], ["cancelled", "Cancel"]],
  SHIPPED: [["delivered", "Mark delivered"], ["cancelled", "Cancel"]],
};

export function OrderStatusButtons({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const options = NEXT_LABEL[status] ?? [];
  if (!options.length) return null;
  async function move(next: string) {
    setBusy(true); setMsg("");
    const res = await fetch("/api/orders", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: next }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg(data.error ?? "Could not update."); return; }
    router.refresh();
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {options.map(([next, label]) => (
        <button key={next} disabled={busy} onClick={() => move(next)}
          className="rounded-full border border-line bg-paper px-3 py-1.5 text-xs font-semibold hover:border-moss hover:text-moss disabled:opacity-60">
          {label}
        </button>
      ))}
      {msg && <span className="text-xs text-signal" role="status">{msg}</span>}
    </span>
  );
}
