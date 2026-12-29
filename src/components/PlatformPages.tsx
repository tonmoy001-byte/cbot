"use client";
import { useCallback, useEffect, useState } from "react";
import { bdt } from "@/lib/catalog";
import { callQueues, completeCallTask, createCallTask, type CallTask } from "@/lib/gaps";

const card = "min-w-0 rounded-3xl border border-line bg-card p-5";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const btn = "rounded-full bg-moss px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const ghost = "rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-semibold";
const Note = ({ children }: { children: React.ReactNode }) =>
  <p className="mt-4 rounded-2xl bg-paper p-3 text-sm text-muted">{children}</p>;

type PlatformData = {
  keys: { id: string; mode: string; prefix: string; last4: string; scopes: string[]; revoked: boolean }[];
  webhooks: { id: string; url: string; events: string[]; active: boolean }[];
  deliveries: { id: string; event: string; status: string; attempts: unknown[] }[];
  audit: { id: string; action: string; target: string; detail: string; actor: string }[];
  auditChainValid: boolean;
  team: { id: string; name: string; role: string; group: string; onDuty: boolean }[];
  onDuty: string[];
  calls: { id: string; from: string; status: string; note: string }[];
  call: { configured: boolean; provider: string | null };
  inventory: { revenueBdt: number; purchaseCostBdt: number; expenseBdt: number; netDemoBdt: number; stockValueBdt: number; stockValueAtPriceBdt?: number; stockUncostedQty?: number; cogsBdt?: number; cogsComplete?: boolean; grossByCogsBdt?: number; lowStock: { productId: string; place: string; qty: number }[] };
  suppliers: { id: string; name: string }[];
  purchases: { id: string; productId: string; qty: number; totalBdt: number; place: string }[];
  expenses: { id: string; label: string; amountBdt: number }[];
  places: string[];
  stockLevels: { productId: string; place: string; qty: number; reorderAt: number }[];
  products: { id: string; name: string; sku: string; stock: number }[];
};

function usePlatform() {
  const [data, setData] = useState<PlatformData | null>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/platform");
    setData(await r.json());
  }, []);
  useEffect(() => { load(); }, [load]);
  const act = async (body: Record<string, unknown>) => {
    const r = await fetch("/api/platform", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json();
    await load();
    return { ok: r.ok, d };
  };
  return { data, msg, setMsg, act, load };
}

export function DevelopersPage() {
  const { data, msg, setMsg, act } = usePlatform();
  const [plainKey, setPlainKey] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("https://example.com/cbot-webhook");
  const [secret, setSecret] = useState("");
  const [callTo, setCallTo] = useState("01712345678");
  const [callTasks, setCallTasks] = useState<CallTask[]>(() => { const now = Date.now(); return [
    { id: "ct1", customer: "Rahim (demo)", phone: "01700000001", reason: "order-confirm", dueAt: now, createdAt: now },
    { id: "ct2", customer: "Fatema (demo)", phone: "01700000002", reason: "callback", dueAt: now - 86400_000, promisedAt: now + 3600_000, createdAt: now },
    { id: "ct3", customer: "Karim (demo)", phone: "01700000003", reason: "follow-up", dueAt: now - 5 * 86400_000, createdAt: now }]; });
  if (!data) return <p className="mt-6 text-sm text-muted">Loading platform demo…</p>;
  return <div className="mt-6 grid gap-4">
    <section className={card}>
      <h2 className="text-xl font-black">Public API · /api/v1</h2>
      <p className="mt-1 text-sm text-muted">Bearer <code>ak_test_…</code> / <code>ak_live_…</code> keys, stored hashed only. 300 req/min/key, Idempotency-Key on POST, cursor pagination. Routes: me, products, orders, customers, conversations mode, leads, bookings. Spec: <a className="font-bold underline" href="/api/v1/openapi.json">/api/v1/openapi.json</a> · MCP: <code>POST /api/mcp</code> (tools/list, tools/call).</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={btn} onClick={async () => {
          const { d } = await act({ action: "create-key", mode: "test" });
          setPlainKey(d.key ?? ""); setMsg(d.error ?? "Test key created — shown once below. Demo store resets on restart.");
        }}>Create test key (demo)</button>
        <button className={ghost} onClick={async () => {
          const { d } = await act({ action: "create-key", mode: "live" });
          setMsg(d.error ?? "Live key created.");
        }}>Create live key</button>
      </div>
      {plainKey && <p className="mt-3 break-all rounded-2xl bg-paper p-3 font-mono text-xs">{plainKey}</p>}
      <ul className="mt-3 space-y-2 text-sm">
        {data.keys.map((k) => <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
          <span className="font-mono text-xs">{k.prefix}…{k.last4}</span>
          <span>{k.mode} · {k.scopes.join(", ")}{k.revoked ? " · revoked" : ""}</span>
          {!k.revoked && <button className={ghost} onClick={async () => { await act({ action: "revoke-key", id: k.id }); setMsg("Key revoked."); }}>Revoke</button>}
        </li>)}
        {data.keys.length === 0 && <li className="text-muted">No keys yet in this demo store.</li>}
      </ul>
      <Note>Demo admin endpoint has no real login yet — it must be replaced by real auth before production deploy. Live keys stay disabled until then.</Note>
    </section>

    <section className={card}>
      <h2 className="text-xl font-black">Webhooks</h2>
      <p className="mt-1 text-sm text-muted">Signed HMAC (<code>X-Cbot-Signature: t=…,v1=…</code>), retry log up to 3 attempts. Delivery is env-gated — blocked means nothing was sent.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
        <input className={input} value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} aria-label="Webhook URL" />
        <button className={btn} onClick={async () => {
          const { d } = await act({ action: "create-webhook", url: webhookUrl, events: ["order.created", "lead.created", "test.ping"] });
          setSecret(d.secret ?? ""); setMsg(d.error ?? "Webhook endpoint created. Secret shown once below.");
        }}>Add endpoint</button>
      </div>
      {secret && <p className="mt-3 break-all rounded-2xl bg-paper p-3 font-mono text-xs">{secret}</p>}
      <ul className="mt-3 space-y-2 text-sm">
        {data.webhooks.map((w) => <li key={w.id} className="break-all rounded-2xl bg-paper p-3">{w.url} · {w.events.join(", ")}</li>)}
      </ul>
      <button className={`${ghost} mt-3`} onClick={async () => {
        const { d } = await act({ action: "test-webhook" });
        setMsg(d.error ?? `Test ping queued: ${d.deliveries?.map((x: { status: string }) => x.status).join(", ")}. ${d.note ?? ""}`);
      }}>Send test ping</button>
      <ul className="mt-3 space-y-1 text-sm text-muted">
        {data.deliveries.slice(0, 5).map((d) => <li key={d.id}>{d.event} · {d.status} · attempts {d.attempts.length}</li>)}
      </ul>
    </section>

    <div className="grid gap-4 lg:grid-cols-2">
      <section className={card} id="team">
        <h2 className="text-xl font-black">Team groups + on-duty</h2>
        <p className="mt-1 text-sm text-muted">On duty now: {data.onDuty.join(", ") || "nobody"}. Handover rings on-duty agents first (demo).</p>
        <ul className="mt-3 space-y-2 text-sm">
          {data.team.map((m) => <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
            <span><b>{m.name}</b> · {m.role} · {m.group}</span>
            <button className={ghost} onClick={async () => { await act({ action: "toggle-duty", id: m.id }); }}>{m.onDuty ? "On duty ✓" : "Off duty"}</button>
          </li>)}
        </ul>
      </section>
      <section className={card} id="calls">
        <h2 className="text-xl font-black">Call desk / phone</h2>
        <p className="mt-1 text-sm text-muted">Provider: {data.call.configured ? data.call.provider ?? "configured" : "not connected — no call will be placed"}. IVR/forwarding needs owner provider account.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
          <input className={input} value={callTo} onChange={(e) => setCallTo(e.target.value)} aria-label="Call number" />
          <button className={btn} onClick={async () => {
            const { d } = await act({ action: "start-call", to: callTo });
            setMsg(d.call?.note ?? d.error ?? "Call attempt recorded.");
          }}>Start call</button>
        </div>
        <div className="mt-3 text-sm"><b>Call queues</b> <span className="text-muted">(demo tasks; start-call enforces canCall + on-duty server-side, telephony env TELEPHONY_*)</span>
          {Object.entries(callQueues(callTasks)).map(([bucket, items]) => <div key={bucket} className="mt-2">
            <b className="capitalize">{bucket}</b> ({items.length})
            {items.map((t) => <div key={t.id} className="mt-1 flex flex-wrap items-center gap-2">
              <span>{t.customer} · {t.phone} · {t.reason}</span>
              {(["answered", "no-answer", "callback", "order-confirmed"] as const).map((o) =>
                <button key={o} className={ghost} onClick={() => { const r = completeCallTask(callTasks, t.id, o);
                  if (r.ok) { setCallTasks(r.tasks); setMsg(`Outcome recorded: ${o}${o === "callback" ? " — re-queued" : ""}`); } else setMsg(r.error); }}>{o}</button>)}
            </div>)}
          </div>)}
          <button className={`${ghost} mt-2`} onClick={() => { const r = createCallTask({ customer: "New follow-up (demo)", phone: callTo, reason: "follow-up" });
            if (r.ok) { setCallTasks([r.task, ...callTasks]); setMsg("Call task created (demo). API: POST /api/v1/call-tasks"); } else setMsg(r.error); }}>Add call task for number above</button>
        </div>
        <ul className="mt-3 space-y-2 text-sm">
          {data.calls.slice(0, 5).map((c) => <li key={c.id} className="rounded-2xl bg-paper p-3"><b>{c.from}</b> · {c.status}<br /><span className="text-muted">{c.note}</span></li>)}
        </ul>
      </section>
    </div>

    <section className={card}>
      <h2 className="text-xl font-black">Audit log {data.auditChainValid ? "· hash chain valid ✓" : "· chain broken"}</h2>
      <ul className="mt-3 space-y-1 text-sm">
        {data.audit.slice(0, 12).map((a) => <li key={a.id} className="rounded-xl bg-paper px-3 py-2"><b>{a.action}</b> · {a.target} · {a.detail} <span className="text-muted">({a.actor})</span></li>)}
        {data.audit.length === 0 && <li className="text-muted">No audit entries yet — create a key or webhook.</li>}
      </ul>
    </section>
    {msg && <p className="rounded-2xl border border-line bg-card p-3 text-sm" role="status">{msg}</p>}
  </div>;
}

export function InventoryPage() {
  const { data, msg, setMsg } = usePlatform();
  const [local, setLocal] = useState<{ purchases: number; note: string }>({ purchases: 0, note: "" });
  const [pur, setPur] = useState({ productId: "", qty: 10, unitCostBdt: 900, place: "Warehouse" });
  const [tr, setTr] = useState({ productId: "", from: "Warehouse", to: "Main shop", qty: 1 });
  const [levels, setLevels] = useState<{ productId: string; place: string; qty: number; reorderAt: number }[] | null>(null);
  if (!data) return <p className="mt-6 text-sm text-muted">Loading inventory demo…</p>;
  const inv = data.inventory;
  const nameOf = (pid: string) => data.products.find((p) => p.id === pid)?.name ?? pid;
  return <div className="mt-6 grid gap-4">
    <section className={card}>
      <h2 className="text-xl font-black">Inventory depth (demo data)</h2>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm lg:grid-cols-5">
        {[["Revenue", inv.revenueBdt], ["Purchase cost", inv.purchaseCostBdt], ["COGS (at unit cost)", inv.cogsBdt ?? 0], ["Expenses", inv.expenseBdt], ["Stock value at cost", inv.stockValueBdt], ["Stock value at price", inv.stockValueAtPriceBdt ?? 0]].map(([label, v]) =>
          <div key={label as string} className="rounded-2xl bg-paper p-3"><p className="text-muted">{label}</p><p className="text-lg font-black">{bdt(v as number)}</p></div>)}
      </div>
      <Note>Stock value is at weighted-average purchase cost; {inv.stockUncostedQty ?? 0} unit(s) have no purchase record (uncosted, flagged — never priced as cost). COGS {inv.cogsComplete ? "complete" : "partial (some sales uncosted)"}. Demo data only.</Note>
    </section>
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={card}>
        <h2 className="text-lg font-black">Stock by place</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {(levels ?? data.stockLevels).map((s) => <li key={`${s.productId}-${s.place}`} className="flex flex-wrap justify-between gap-2 rounded-2xl bg-paper p-3">
            <span>{nameOf(s.productId)}</span><span>{s.place} · <b>{s.qty}</b>{s.reorderAt > 0 && s.qty <= s.reorderAt ? " · low ⚠" : ""}</span>
          </li>)}
        </ul>
        <p className="mt-3 text-sm text-muted">Places: {data.places.join(" · ")} · Low-stock lines: {inv.lowStock.length}</p>
      </section>
      <section className={card}>
        <h2 className="text-lg font-black">Suppliers, purchases, expenses</h2>
        <p className="mt-2 text-sm">Suppliers: {data.suppliers.map((s) => s.name).join(", ")}</p>
        <ul className="mt-3 space-y-2 text-sm">
          {data.purchases.map((p) => <li key={p.id} className="rounded-2xl bg-paper p-3">{nameOf(p.productId)} × {p.qty} → {p.place} · {bdt(p.totalBdt)}</li>)}
          {data.purchases.length === 0 && <li className="text-muted">No purchases recorded in demo store yet. Purchase logic + stock update is covered by tests; recording UI needs DB phase.</li>}
          {data.expenses.map((e) => <li key={e.id} className="rounded-2xl bg-paper p-3">{e.label} · {bdt(e.amountBdt)}</li>)}
        </ul>
        <div className="mt-3 grid gap-2 text-sm">
          <b>Record purchase (demo state; API: POST /api/v1/inventory/purchases with write key)</b>
          <div className="grid gap-2 sm:grid-cols-4">
            <select className={input} value={pur.productId} onChange={(e) => setPur({ ...pur, productId: e.target.value })} aria-label="Purchase product">
              <option value="">Product…</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <input type="number" className={input} value={pur.qty} onChange={(e) => setPur({ ...pur, qty: Number(e.target.value) })} aria-label="Purchase qty" />
            <input type="number" className={input} value={pur.unitCostBdt} onChange={(e) => setPur({ ...pur, unitCostBdt: Number(e.target.value) })} aria-label="Unit cost BDT" />
            <select className={input} value={pur.place} onChange={(e) => setPur({ ...pur, place: e.target.value })} aria-label="Purchase place">
              {data.places.map((pl) => <option key={pl}>{pl}</option>)}</select>
          </div>
          <button className={btn} disabled={!pur.productId || pur.qty <= 0} onClick={() => {
            const base = levels ?? data.stockLevels;
            setLevels(base.map((l) => l.productId === pur.productId && l.place === pur.place ? { ...l, qty: l.qty + pur.qty } : l));
            setLocal({ purchases: local.purchases + 1, note: `Purchase recorded in demo state: ${nameOf(pur.productId)} ×${pur.qty} @${bdt(pur.unitCostBdt)} → ${pur.place}. Persist via API/DB — not claimed saved.` });
          }}>Record purchase</button>
          <b className="mt-2">Transfer stock (demo state; API: POST /api/v1/inventory/transfer)</b>
          <div className="grid gap-2 sm:grid-cols-4">
            <select className={input} value={tr.productId} onChange={(e) => setTr({ ...tr, productId: e.target.value })} aria-label="Transfer product">
              <option value="">Product…</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <select className={input} value={tr.from} onChange={(e) => setTr({ ...tr, from: e.target.value })} aria-label="Transfer from">{data.places.map((pl) => <option key={pl}>{pl}</option>)}</select>
            <select className={input} value={tr.to} onChange={(e) => setTr({ ...tr, to: e.target.value })} aria-label="Transfer to">{data.places.map((pl) => <option key={pl}>{pl}</option>)}</select>
            <input type="number" className={input} value={tr.qty} onChange={(e) => setTr({ ...tr, qty: Number(e.target.value) })} aria-label="Transfer qty" />
          </div>
          <button className={ghost} disabled={!tr.productId || tr.from === tr.to || tr.qty <= 0} onClick={() => {
            const base = levels ?? data.stockLevels;
            const src = base.find((l) => l.productId === tr.productId && l.place === tr.from);
            if (!src || src.qty < tr.qty) { setLocal({ ...local, note: "Not enough stock at source place — transfer blocked." }); return; }
            setLevels(base.map((l) => l.productId === tr.productId && l.place === tr.from ? { ...l, qty: l.qty - tr.qty }
              : l.productId === tr.productId && l.place === tr.to ? { ...l, qty: l.qty + tr.qty } : l));
            setLocal({ ...local, note: `Transferred ${tr.qty} × ${nameOf(tr.productId)} ${tr.from} → ${tr.to} (demo state).` });
          }}>Transfer</button>
        </div>
        {local.note && <p className="mt-2 text-sm text-muted">{local.note}</p>}
      </section>
    </div>
    {msg && <p className="rounded-2xl border border-line bg-card p-3 text-sm">{msg}</p>}
  </div>;
}
