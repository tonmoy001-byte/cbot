"use client";
import { useCallback, useEffect, useState } from "react";
import { bdt } from "@/lib/catalog";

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
  inventory: { revenueBdt: number; purchaseCostBdt: number; expenseBdt: number; netDemoBdt: number; stockValueBdt: number; lowStock: { productId: string; place: string; qty: number }[] };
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
  if (!data) return <p className="mt-6 text-sm text-muted">Loading inventory demo…</p>;
  const inv = data.inventory;
  const nameOf = (pid: string) => data.products.find((p) => p.id === pid)?.name ?? pid;
  return <div className="mt-6 grid gap-4">
    <section className={card}>
      <h2 className="text-xl font-black">Inventory depth (demo data)</h2>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm lg:grid-cols-5">
        {[["Revenue", inv.revenueBdt], ["Purchase cost", inv.purchaseCostBdt], ["Expenses", inv.expenseBdt], ["Net (demo)", inv.netDemoBdt], ["Stock value", inv.stockValueBdt]].map(([label, v]) =>
          <div key={label as string} className="rounded-2xl bg-paper p-3"><p className="text-muted">{label}</p><p className="text-lg font-black">{bdt(v as number)}</p></div>)}
      </div>
      <Note>Demo maths: purchase cost is total buying cost, not per-order COGS, until database phase. Nothing here is a real shop&apos;s money.</Note>
    </section>
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={card}>
        <h2 className="text-lg font-black">Stock by place</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {data.stockLevels.map((s) => <li key={`${s.productId}-${s.place}`} className="flex flex-wrap justify-between gap-2 rounded-2xl bg-paper p-3">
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
        <button className={`${ghost} mt-3`} onClick={() => { setLocal({ purchases: local.purchases + 1, note: "Demo only: real purchase recording waits for database + auth, so stock/money are never faked." }); setMsg(""); }}>
          Record purchase (demo check)
        </button>
        {local.note && <p className="mt-2 text-sm text-muted">{local.note}</p>}
      </section>
    </div>
    {msg && <p className="rounded-2xl border border-line bg-card p-3 text-sm">{msg}</p>}
  </div>;
}
