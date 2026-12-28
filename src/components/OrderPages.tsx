"use client";
import { useEffect, useState } from "react";
import { bdt, quote, seedBrain } from "@/lib/catalog";

const card = "rounded-3xl border border-line bg-card p-5";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const btn = "rounded-full bg-moss px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50";

export function ProductOrderPage({ productId }: { productId: string }) {
  const product = seedBrain.products.find((p) => p.id === productId);
  const [form, setForm] = useState({ qty: "1", zone: "Dhaka", name: "", phone: "", address: "" });
  const [msg, setMsg] = useState("");
  const [statusPath, setStatusPath] = useState("");
  if (!product) return <main className="mx-auto max-w-xl p-6"><section className={card}>
    <h1 className="text-2xl font-black">Product not found</h1>
    <p className="mt-2 text-sm text-muted">Ei product catalog e nai. <a className="underline" href="/shop">Shop dekhun</a></p></section></main>;
  const rule = seedBrain.delivery.find((d) => d.zone === form.zone) ?? null;
  const q = quote(product, Number(form.qty) || 1, rule, 0, seedBrain);
  const submit = async () => {
    const r = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId, ...form, qty: Number(form.qty) || 1 }) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(data.error ?? "Order failed."); return; }
    setStatusPath(data.statusPath);
    setMsg(`Order ${data.order.id} received — pending, human confirm korben. Total ${bdt(data.order.total)} COD. Nothing charged.`);
  };
  return <main className="mx-auto w-full max-w-xl p-4 sm:p-8">
    <p className="text-sm font-semibold text-muted">Demo Gadget House · order page (demo)</p>
    <section className={`${card} mt-3`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-paper text-xl font-black">{product.photoLabel}</div>
        <span className="rounded-full bg-paper px-2 py-1 text-xs font-semibold">{product.stock > 0 ? `Stock ${product.stock}` : "Stock out"}</span>
      </div>
      <h1 className="mt-3 text-2xl font-black">{product.name}</h1>
      <p className="text-sm text-muted">{product.category} · code {product.sku}
        {product.variants.length ? ` · ${product.variants.map((v) => `${v.label}: ${v.stock}`).join(", ")}` : ""}</p>
      <p className="mt-2 text-3xl font-black">{bdt(product.priceBdt)}</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <label className="text-sm">Qty<input className={`${input} mt-1`} inputMode="numeric" value={form.qty}
          onChange={(e) => setForm({ ...form, qty: e.target.value })} /></label>
        <label className="text-sm">Delivery zone<select className={`${input} mt-1`} value={form.zone}
          onChange={(e) => setForm({ ...form, zone: e.target.value })}>
          {seedBrain.delivery.map((d) => <option key={d.id}>{d.zone}</option>)}</select></label>
        <input className={input} placeholder="Apnar name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className={input} placeholder="Mobile 01XXXXXXXXX" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <input className={`${input} sm:col-span-2`} placeholder="Full address" value={form.address}
          onChange={(e) => setForm({ ...form, address: e.target.value })} />
      </div>
      <dl className="mt-4 space-y-1 text-sm">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{bdt(q.subtotal)}</dd></div>
        <div className="flex justify-between"><dt>Delivery ({form.zone})</dt><dd>{q.delivery === 0 ? "free" : q.delivery === null ? "—" : bdt(q.delivery)}</dd></div>
        <div className="flex justify-between text-base font-black"><dt>Total COD</dt><dd>{q.total === null ? "—" : bdt(q.total)}</dd></div>
      </dl>
      <button className={`${btn} mt-4 w-full`} disabled={product.stock <= 0} onClick={submit}>
        {product.stock > 0 ? "Order confirm korun (COD)" : "Stock out"}</button>
      {msg && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm" role="status">{msg}
        {statusPath && <a className="mt-2 block font-bold underline" href={statusPath}>Order status dekhun</a>}</p>}
      <p className="mt-3 text-xs text-muted">AI assistant order nileo human confirm koren. Online payment connected na — Cash on Delivery.</p>
    </section>
  </main>;
}

export function OrderStatusPage({ id }: { id: string }) {
  const [order, setOrder] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token") ?? "";
    fetch(`/api/orders?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`)
      .then(async (r) => { const d = await r.json(); if (!r.ok) setError(d.error ?? "Not found."); else setOrder(d.order); })
      .catch(() => setError("Could not load order status."));
  }, [id]);
  return <main className="mx-auto w-full max-w-xl p-4 sm:p-8"><section className={card}>
    <p className="text-sm font-semibold text-muted">Order status (demo)</p>
    <h1 className="mt-1 text-2xl font-black">{id}</h1>
    {error && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm">{error}</p>}
    {!order && !error && <p className="mt-3 text-sm text-muted">Loading…</p>}
    {order && <dl className="mt-4 space-y-2 text-sm">
      <div className="flex justify-between"><dt>Product</dt><dd className="font-bold">{String(order.productName)} × {String(order.qty)}</dd></div>
      <div className="flex justify-between"><dt>Status</dt><dd className="font-bold">{String(order.status)} — human confirm korben</dd></div>
      <div className="flex justify-between"><dt>Delivery</dt><dd>{String(order.zone)} · {bdt(Number(order.delivery))}</dd></div>
      <div className="flex justify-between text-base font-black"><dt>Total COD</dt><dd>{bdt(Number(order.total))}</dd></div>
    </dl>}
    <a className="mt-4 inline-block text-sm font-bold underline" href="/shop">Shop e firun</a>
  </section></main>;
}
