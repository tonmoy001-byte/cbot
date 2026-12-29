"use client";
import { useEffect, useState } from "react";
import { bdt, isLive, productSlug, quote, emptyBrain, type Brain, type Product } from "@/lib/catalog";

const card = "rounded-3xl border border-line bg-card p-5";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const btn = "rounded-full bg-moss px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50";
const ghost = "rounded-full border border-line bg-paper px-4 py-2 text-sm font-semibold";

/** Photo if owner supplied an https imageUrl, else honest labelled placeholder. */
export function ProductPhoto({ product, large }: { product: Product; large?: boolean }) {
  const cls = large ? "h-44 w-full" : "h-14 w-14 shrink-0";
  if (product.imageUrl?.startsWith("https://"))
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={product.imageUrl} alt={product.name} className={`${cls} rounded-2xl object-cover`} />;
  return <div className={`flex ${cls} items-center justify-center rounded-2xl bg-paper text-xl font-black`}
    aria-label={`${product.name} photo placeholder`}>{product.photoLabel}</div>;
}

export function OtherProducts({ excludeId, brain = emptyBrain }: { excludeId: string; brain?: Brain }) {
  const others = brain.products.filter((p) => p.id !== excludeId && isLive(p));
  return <section className={`${card} mt-4`}>
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-lg font-bold">Other products</h2>
      <a className={ghost} href="/shop">See all</a>
    </div>
    <ul className="mt-3 grid gap-3 sm:grid-cols-3">
      {others.map((p) => <li key={p.id} className="rounded-2xl bg-paper p-3">
        <ProductPhoto product={p} />
        <p className="mt-2 text-sm font-bold">{p.name}</p>
        <p className="text-sm text-muted">{bdt(p.priceBdt)} · {p.stock > 0 ? `stock ${p.stock}` : "stock out"}</p>
        <div className="mt-2 flex gap-2">
          <a className={ghost} href={`/order/${p.id}`}>Order</a>
          <a className={ghost} href={`/landing/${productSlug(p)}`}>Details</a>
        </div>
      </li>)}
    </ul>
  </section>;
}

type Bill = { title: string; lines: string[]; statusPath: string };

export function ProductOrderPage({ productId }: { productId: string }) {
  const [brain, setBrain] = useState<Brain>(emptyBrain);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { fetch("/api/orders?brain=1").then((r) => r.json()).then((d) => { if (d.brain) setBrain(d.brain); }).catch(() => {}).finally(() => setLoaded(true)); }, []);
  const product = brain.products.find((p) => isLive(p) && (p.id === productId
    || p.sku.toLowerCase() === productId.toLowerCase() || productSlug(p) === productId.toLowerCase()));
  const [step, setStep] = useState<"details" | "checkout" | "done">("details");
  const [variant, setVariant] = useState("");
  const [form, setForm] = useState({ qty: "1", zone: "", name: "", phone: "", address: "", offerCode: "", discountReq: "0" });
  const [msg, setMsg] = useState("");
  const [bill, setBill] = useState<Bill | null>(null);
  if (!product && !loaded) return <main className="mx-auto max-w-xl p-6"><section className={card}><p className="text-sm text-muted">Loading product…</p></section></main>;
  if (!product) return <main className="mx-auto max-w-xl p-6"><section className={card}>
    <h1 className="text-2xl font-black">Product not found</h1>
    <p className="mt-2 text-sm text-muted">Ei product catalog e nai. <a className="underline" href="/shop">Shop dekhun</a></p></section></main>;
  const rule = brain.delivery.find((d) => d.zone === form.zone) ?? null;
  const q = quote(product, Number(form.qty) || 1, rule, Number(form.discountReq) || 0, brain, { offerCode: form.offerCode || undefined });
  const chosen = product.variants.find((v) => v.label === variant);
  const canBuy = product.stock > 0 && (!product.variants.length || (!!chosen && chosen.stock > 0));
  const submit = async () => {
    const r = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId: product.id, variant, ...form, qty: Number(form.qty) || 1, discountReq: Number(form.discountReq) || 0, offerCode: form.offerCode || undefined }) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(data.error ?? "Order failed."); return; }
    setBill(data.bill); setStep("done"); setMsg("");
  };
  return <main className="mx-auto w-full max-w-xl p-4 sm:p-8">
    <p className="text-sm font-semibold text-muted">{brain.shop?.name || "Shop"} · product page</p>
    <section className={`${card} mt-3`}>
      <ProductPhoto product={product} large />
      <div className="mt-3 flex items-start justify-between gap-3">
        <h1 className="text-2xl font-black">{product.name}</h1>
        <span className="rounded-full bg-paper px-2 py-1 text-xs font-semibold">
          {product.stock > 0 ? `Stock ${product.stock}` : "Stock out"}</span>
      </div>
      <p className="text-sm text-muted">{product.category} · code {product.sku}</p>
      <p className="mt-2 text-3xl font-black">{bdt(product.priceBdt)}</p>
      <ul className="mt-3 space-y-1 text-sm text-muted">
        {brain.delivery.map((d) => <li key={d.id}>
          Delivery {d.zone}: {bdt(d.chargeBdt)}{d.freeAboveBdt ? ` (free above ${bdt(d.freeAboveBdt)})` : ""} · ETA {d.eta}</li>)}
      </ul>

      {step === "details" && <>
        {product.variants.length > 0 && <fieldset className="mt-4">
          <legend className="text-sm font-bold">Size / option choose korun</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {product.variants.map((v) => <button key={v.label} type="button" disabled={v.stock <= 0}
              aria-pressed={variant === v.label} onClick={() => setVariant(v.label)}
              className={variant === v.label ? btn : ghost}>
              {v.label} ({v.stock > 0 ? v.stock : "out"})</button>)}
          </div>
        </fieldset>}
        <button className={`${btn} mt-4 w-full`} disabled={!canBuy}
          onClick={() => setStep("checkout")}>
          {product.stock <= 0 ? "Stock out" : product.variants.length && !variant ? "Age size choose korun" : "Buy Now"}</button>
      </>}

      {step === "checkout" && <>
        <p className="mt-4 text-sm font-bold">Checkout — messaging lagbe na
          {variant ? ` · ${variant}` : ""}</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="text-sm">Qty<input className={`${input} mt-1`} inputMode="numeric" value={form.qty}
            onChange={(e) => setForm({ ...form, qty: e.target.value })} /></label>
          <label className="text-sm">Delivery zone<select className={`${input} mt-1`} value={form.zone}
            onChange={(e) => setForm({ ...form, zone: e.target.value })}>
            <option value="">Zone unset — charge later</option>{brain.delivery.map((d) => <option key={d.id}>{d.zone}</option>)}</select></label>
          <input className={input} placeholder="Apnar name" value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className={input} placeholder="Mobile 01XXXXXXXXX" value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <input className={`${input} sm:col-span-2`} placeholder="Full address" value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <input className={input} placeholder="Offer code (optional)" value={form.offerCode}
            onChange={(e) => setForm({ ...form, offerCode: e.target.value })} />
          <input className={input} placeholder="Discount ask BDT" inputMode="numeric" value={form.discountReq}
            onChange={(e) => setForm({ ...form, discountReq: e.target.value })} />
        </div>
        <dl className="mt-4 space-y-1 text-sm">
          <div className="flex justify-between"><dt>Subtotal</dt><dd>{bdt(q.subtotal)}</dd></div>
          <div className="flex justify-between"><dt>Delivery ({form.zone || "zone unset"}{rule ? `, ETA ${rule.eta}` : ""})</dt>
            <dd>{q.delivery === 0 ? "free" : q.delivery === null ? "charge later" : bdt(q.delivery)}</dd></div>
          {q.discount > 0 && <div className="flex justify-between"><dt>Discount ({q.offer})</dt><dd>−{bdt(q.discount)}</dd></div>}
          {Number(form.discountReq) > 0 && q.discount === 0 && <p className="text-muted">Discount pete valid offer code lagbe.</p>}
          <div className="flex justify-between text-base font-black"><dt>Total COD{q.delivery === null ? " (delivery pore)" : ""}</dt>
            <dd>{bdt(q.subtotal + (q.delivery ?? 0) - q.discount)}</dd></div>
        </dl>
        <button className={`${btn} mt-4 w-full`} onClick={submit}>Confirm order (COD)</button>
        <button className={`${ghost} mt-2`} onClick={() => setStep("details")}>Back</button>
      </>}

      {step === "done" && bill && <div className="mt-4 rounded-2xl bg-paper p-4" role="status">
        <h2 className="font-black">{bill.title}</h2>
        <ul className="mt-2 space-y-1 text-sm">{bill.lines.map((l) => <li key={l}>{l}</li>)}</ul>
        <a className="mt-3 inline-block font-bold underline" href={bill.statusPath}>Order status dekhun</a>
        <p className="mt-2 text-xs text-muted">Order saved. Status link diye order track korte parben.</p>
      </div>}
      {msg && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm" role="alert">{msg}</p>}
      <p className="mt-3 text-xs text-muted">Human confirm koren dispatch er age. Online payment connected na — Cash on Delivery, nothing charged.</p>
    </section>
    <OtherProducts excludeId={product.id} brain={brain} />
  </main>;
}

export function OrderStatusPage({ id }: { id: string }) {
  const [order, setOrder] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token") ?? "";
    const load = () => fetch(`/api/orders?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`)
      .then(async (r) => { const d = await r.json(); if (!r.ok) setError(d.error ?? "Not found."); else setOrder(d.order); })
      .catch(() => setError("Could not load order status."));
    load();
    const t = setInterval(load, 15000); // status changes reflect without manual reload
    return () => clearInterval(t);
  }, [id]);
  const history = Array.isArray(order?.history) ? order.history as { status: string; at: number }[] : [];
  return <main className="mx-auto w-full max-w-xl p-4 sm:p-8"><section className={card}>
    <p className="text-sm font-semibold text-muted">Order status</p>
    <h1 className="mt-1 text-2xl font-black">{id}</h1>
    {error && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm">{error}</p>}
    {!order && !error && <p className="mt-3 text-sm text-muted">Loading…</p>}
    {order && <>
      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex justify-between"><dt>Product</dt>
          <dd className="font-bold">{String(order.productName)}{order.variant ? ` (${String(order.variant)})` : ""} × {String(order.qty)}</dd></div>
        <div className="flex justify-between"><dt>Status</dt><dd className="font-bold">{String(order.status)}</dd></div>
        <div className="flex justify-between"><dt>Delivery</dt>
          <dd>{String(order.zone)} · {order.delivery === null ? "charge later" : bdt(Number(order.delivery))} · ETA {String(order.eta)}</dd></div>
        {order.statusLabel ? <div className="flex justify-between"><dt>Source</dt><dd>{String(order.statusLabel)}</dd></div> : null}
        <div className="flex justify-between"><dt>Mobile</dt><dd>{String(order.customerPhone)}</dd></div>
        <div className="flex justify-between text-base font-black"><dt>Total COD</dt><dd>{bdt(Number(order.total))}</dd></div>
      </dl>
      {history.length > 0 && <ol className="mt-4 space-y-1 text-sm text-muted">
        {history.map((h, i) => <li key={i}>{h.status} · {new Date(h.at).toLocaleString()}</li>)}
      </ol>}
    </>}
    <a className="mt-4 inline-block text-sm font-bold underline" href="/shop">See all products</a>
  </section></main>;
}
