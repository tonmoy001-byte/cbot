"use client";
import { useEffect, useState } from "react";
import { bdt } from "@/lib/catalog";
import { seedEngine, type EngineState } from "@/lib/conversation";
import {
  ADDONS, CREDIT_PACKS, confirmTopup, createTopup, expireTopups, expireTrial,
  failTopup, invoiceFor, isLowBalance, normalizeEngine, setLowBalanceThreshold,
  toggleAddonInterest, usageCsv, type PaymentMethod, type TopupOrder,
} from "@/lib/billing";

const card = "min-w-0 rounded-3xl border border-line bg-card p-5";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const btn = "rounded-full bg-moss px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const ghost = "rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-semibold";
function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-4 rounded-2xl bg-paper p-3 text-sm text-muted">{children}</p>;
}

export function BillingPage() {
  const [state, setState] = useState<EngineState>(() => seedEngine());
  const [mounted, setMounted] = useState(false);
  const [pack, setPack] = useState<number>(500);
  const [custom, setCustom] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("manual-qr");
  const [msg, setMsg] = useState("");
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [invoice, setInvoice] = useState<TopupOrder | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("cbot-engine-v1");
      if (raw) setState(expireTopups(normalizeEngine(JSON.parse(raw))));
    } catch {}
    setMounted(true);
  }, []);
  const save = (s: EngineState) => {
    setState(s);
    try { localStorage.setItem("cbot-engine-v1", JSON.stringify(s)); } catch {}
  };
  if (!mounted) return <Note>Loading demo billing…</Note>;

  const amount = custom ? Number(custom) : pack;
  const create = () => {
    const r = createTopup(state, amount, method);
    if (r.error) { setMsg(r.error); return; }
    save(r.state);
    setMsg(method === "bkash"
      ? `Intent ${r.topup!.id} pending. bKash is not connected (no API credentials yet) — no payment page, nothing marked paid. Owner steps in docs/billing-setup.md.`
      : `Intent ${r.topup!.id} pending. Bangla QR payee not configured yet — no QR shown. Owner confirms with reference + exact ৳${amount} after real payment; demo confirm below simulates that owner step, no real money moves.`);
  };
  const downloadCsv = () => {
    const blob = new Blob([usageCsv(state.ledger)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "cbot-usage.csv"; a.click();
    URL.revokeObjectURL(a.href);
  };

  return <div className="mt-6 min-w-0 space-y-4">
    <Note>Phase 5 money code, credential-gated. 1 credit = ৳1, packs ৳200–৳10,000, credits never expire, failed AI jobs are not charged. No real payment is connected: bKash needs owner API credentials (merchant account exists, API credentials not yet), Bangla QR needs payee config. Demo state saves in this browser only.</Note>

    <section className={`${card} flex flex-wrap items-center gap-5`}>
      <div><p className="text-sm text-muted">Balance</p><p className="text-4xl font-black">{state.credits} credits</p></div>
      <div><p className="text-sm text-muted">Trial</p><p className="text-xl font-bold">{state.hasPaidTopup ? "Paid account" : `${state.trialDaysLeft} days left (demo)`}</p></div>
      <div><p className="text-sm text-muted">Assistant</p>
        <p className="text-xl font-bold">{state.assistantStopped ? "Stopped — top up to reactivate" : "On (demo)"}</p></div>
      {isLowBalance(state) && <span className="rounded-full bg-signal px-3 py-1 text-sm font-bold text-white">Low balance alert</span>}
      <div className="flex flex-wrap gap-2">
        <button className={ghost} onClick={downloadCsv}>Download usage CSV</button>
        {!state.hasPaidTopup && !state.assistantStopped &&
          <button className={ghost} onClick={() => { save(expireTrial({ ...state, trialDaysLeft: 0 })); setMsg("Trial expired (demo): assistant stopped even with balance. Confirm a paid top-up to reactivate."); }}>Simulate trial end</button>}
      </div>
      <label className="text-sm">Low-balance alert at
        <input className={`${input} mt-1`} style={{ width: 112 }} inputMode="numeric" defaultValue={state.lowBalanceThreshold ?? 20}
          onBlur={(e) => save(setLowBalanceThreshold(state, Number(e.target.value)))} /> credits</label>
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">Buy credits</h2>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {CREDIT_PACKS.map((p) => <button key={p} onClick={() => { setPack(p); setCustom(""); }}
          className={`rounded-2xl p-4 text-left ${!custom && pack === p ? "bg-moss text-white" : "bg-paper"}`}>
          <span className="block text-2xl font-black">{p.toLocaleString()}</span>
          <span className="text-sm opacity-80">credits · {bdt(p)}</span></button>)}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <input className={input} placeholder="Custom amount ৳200–৳10,000" inputMode="numeric" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <select className={input} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
          <option value="manual-qr">Bangla QR / manual confirm (payee not configured)</option>
          <option value="bkash">bKash Tokenized Checkout (not connected)</option>
        </select>
        <button className={btn} onClick={create}>Create top-up intent · {bdt(amount || 0)}</button>
      </div>
      {msg && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm">{msg}</p>}
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">Top-ups</h2>
      {(state.topups ?? []).length === 0 && <p className="mt-2 text-sm text-muted">No top-ups yet. Create an intent above — credit grants only after verified payment / owner confirm, exactly once.</p>}
      <ul className="mt-3 space-y-2 text-sm">{(state.topups ?? []).map((t) =>
        <li key={t.id} className="rounded-2xl bg-paper p-3">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <b>{t.id} · {bdt(t.amountBdt)} = {t.credits} credits · {t.method}</b>
            <span className="rounded-full bg-card px-2 py-1 text-xs font-bold">{t.status}</span></span>
          <span className="mt-1 block text-xs text-muted">
            Created {new Date(t.createdAt).toLocaleString()} · expires {new Date(t.expiresAt).toLocaleString()}
            {t.providerRef ? ` · ref ${t.providerRef}` : ""}{t.note ? ` · ${t.note}` : ""}</span>
          <span className="mt-2 flex flex-wrap gap-2">
            {t.status === "pending" && <>
              <input className="w-44 rounded-xl border border-line bg-card px-3 py-1.5 text-sm" placeholder="Payment reference"
                value={refs[t.id] ?? ""} onChange={(e) => setRefs({ ...refs, [t.id]: e.target.value })} />
              <button className={ghost} onClick={() => {
                const r = confirmTopup(state, t.id, { amountBdt: t.amountBdt, providerRef: refs[t.id] || "DEMO-REF" });
                save(r.state); setMsg(r.granted ? `Paid (demo owner confirm): +${t.credits} credits granted once, assistant running.` : r.error ?? "");
              }}>Owner confirm paid (demo)</button>
              <button className={ghost} onClick={() => { save(failTopup(state, t.id, "demo failure")); setMsg("Top-up failed (demo) — no credit granted."); }}>Mark failed (demo)</button>
            </>}
            <button className={ghost} onClick={() => setInvoice(t)}>Invoice / receipt</button>
          </span>
        </li>)}</ul>
      {invoice && <div className="mt-4 rounded-2xl border border-line bg-paper p-4 text-sm">
        {(() => { const inv = invoiceFor(invoice); return <>
          <p className="text-lg font-black">{inv.invoiceId} · {inv.status}</p>
          <p className="mt-1">{inv.credits} credits · {bdt(inv.amountBdt)} · {inv.method}{inv.providerRef ? ` · ref ${inv.providerRef}` : ""}</p>
          <p className="text-muted">Created {inv.createdAt}{inv.paidAt ? ` · paid ${inv.paidAt}` : ""}</p>
          <p className="mt-1">{inv.note}</p>
          <button className={`${ghost} mt-2`} onClick={() => window.print()}>Print</button>
        </>; })()}
      </div>}
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">Monthly add-ons (placeholder, not charged)</h2>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">{ADDONS.map((a) =>
        <div key={a.id} className="rounded-2xl bg-paper p-4 text-sm">
          <p className="font-bold">{a.label}</p>
          <p className="text-muted">{bdt(a.priceBdt)}/{a.period} planned — not active, nothing charged.</p>
          <button className={`${ghost} mt-2`} onClick={() => save(toggleAddonInterest(state, a.id))}>
            {(state.addonInterest ?? []).includes(a.id) ? "Interested ✓ (no charge)" : "Notify me"}</button>
        </div>)}</div>
    </section>
  </div>;
}
