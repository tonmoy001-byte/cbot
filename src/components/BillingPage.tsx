"use client";
import { useEffect, useState } from "react";
import { bdt } from "@/lib/catalog";
import { seedEngine, type EngineState } from "@/lib/conversation";
import {
  ADDONS, CREDIT_PACKS, PAYMENT_METHOD_LABELS, STATEMENT_RANGES, TOPUP_TERMS,
  confirmTopup, createTopup, expireTopups, expireTrial, failTopup, invoiceFor,
  isLowBalance, normalizeEngine, qrRenderData, quoteWhatsappSubscription, repeatTopup,
  setLowBalanceThreshold, statementForRange, statementRangeBounds, toggleAddonInterest,
  usageCsv, whatsappReminder, type PaymentMethod, type TopupOrder,
} from "@/lib/billing";
import { createPaymentLink, paylinkCopyMessage } from "@/lib/paylinks";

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
  const [pack, setPack] = useState<number>(1000);
  const [custom, setCustom] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("manual-qr");
  const [msg, setMsg] = useState("");
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [invoice, setInvoice] = useState<TopupOrder | null>(null);
  const [terms, setTerms] = useState(false);
  const [range, setRange] = useState<typeof STATEMENT_RANGES[number]>("30d");
  const [waMonths, setWaMonths] = useState(1);
  const [payPurpose, setPayPurpose] = useState<"credit" | "whatsapp">("credit");
  const [copyMsg, setCopyMsg] = useState("");
  const [qr, setQr] = useState<{ payload: string; createdAt: number } | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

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
    const r = createTopup(state, amount, method, Date.now(), { termsAccepted: terms });
    if (r.error) { setMsg(r.error); return; }
    save(r.state);
    if (method === "manual-qr") setQr({ payload: `CBOT-TOPUP:${r.topup!.id}:BDT:${amount}`, createdAt: Date.now() });
    setMsg(`Intent ${r.topup!.id} pending via ${PAYMENT_METHOD_LABELS[method]}. Provider not connected (gated stub / no credentials) — no payment page, no fake QR, nothing marked paid. Owner confirms with reference + exact ৳${amount} after real payment; demo confirm below simulates that owner step, no real money moves.`);
  };
  const downloadCsv = () => {
    const b = statementRangeBounds(range); const blob = new Blob([usageCsv(state.ledger, b)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "cbot-usage.csv"; a.click();
    URL.revokeObjectURL(a.href);
  };

  return <div className="mt-6 min-w-0 space-y-4">
    <Note>Phase 5 money code, credential-gated. 1 credit = ৳1, packs ৳1,000/2,000/5,000/10,000 or custom (min ৳1,000), credits never expire, failed AI jobs are not charged. No real payment is connected: bKash needs owner API credentials (merchant account exists, API credentials not yet), Bangla QR needs payee config. Demo state saves in this browser only.</Note>

    <section className={`${card} flex flex-wrap items-center gap-5`}>
      <div><p className="text-sm text-muted">Balance</p><p className="text-4xl font-black">{state.credits} credits</p></div>
      <div><p className="text-sm text-muted">Trial</p><p className="text-xl font-bold">{state.hasPaidTopup ? "Paid account" : `${state.trialDaysLeft} days left (demo)`}</p></div>
      <div><p className="text-sm text-muted">Assistant</p>
        <p className="text-xl font-bold">{state.assistantStopped ? "Stopped — top up to reactivate" : "On (demo)"}</p></div>
      {isLowBalance(state) && <span className="rounded-full bg-signal px-3 py-1 text-sm font-bold text-white">Low balance alert</span>}
      <div className="flex flex-wrap gap-2">
        <select className="rounded-xl border border-line bg-paper px-2 py-1.5 text-sm" value={range} onChange={(e) => setRange(e.target.value as typeof range)}>
          {STATEMENT_RANGES.map((r) => <option key={r} value={r}>Statement: {r}</option>)}
        </select>
        <button className={ghost} onClick={downloadCsv}>Download statement CSV</button>
        <span className="text-sm text-muted">{(() => { const b = statementRangeBounds(range); const st = statementForRange(state.ledger, b.fromAt, b.toAt); return `${st.count} lines · +${st.credited} / -${st.debited} credits`; })()}</span>
        {!state.hasPaidTopup && !state.assistantStopped &&
          <button className={ghost} onClick={() => { save(expireTrial({ ...state, trialDaysLeft: 0 })); setMsg("Trial expired (demo): assistant stopped even with balance. Confirm a paid top-up to reactivate."); }}>Simulate trial end</button>}
      </div>
      <label className="text-sm">Low-balance alert at
        <input className={`${input} mt-1`} style={{ width: 112 }} inputMode="numeric" defaultValue={state.lowBalanceThreshold ?? 20}
          onBlur={(e) => save(setLowBalanceThreshold(state, Number(e.target.value)))} /> credits</label>
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">Buy credits</h2>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {CREDIT_PACKS.map((p) => <button key={p} onClick={() => { setPack(p); setCustom(""); }}
          className={`rounded-2xl p-4 text-left ${!custom && pack === p ? "bg-moss text-white" : "bg-paper"}`}>
          <span className="block text-2xl font-black">{p.toLocaleString()}</span>
          <span className="text-sm opacity-80">credits · {bdt(p)}</span></button>)}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <input className={input} placeholder="Custom amount, min ৳1,000" inputMode="numeric" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <select className={input} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
          {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
        </select>
        <button className={btn} disabled={!terms} onClick={create}>Create top-up intent · {bdt(amount || 0)}</button>
      </div>
      <label className="mt-3 flex items-start gap-2 text-sm">
        <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
        <span>{TOPUP_TERMS}</span>
      </label>
      {qr && (() => { const q = qrRenderData(qr.payload, qr.createdAt); return <div className="mt-3 rounded-2xl bg-paper p-3 text-sm">
        <b>QR payload (demo reference, not a scannable QR):</b> <span className="break-all font-mono text-xs">{q.payload}</span>
        <span className="block text-muted">{q.note} Real Bangla QR payload appears only when payee + acquirer GUI are configured.</span>
        {q.expired && <button className={`${ghost} mt-2`} onClick={() => setQr({ ...qr, createdAt: Date.now() })}>Regenerate (60s)</button>}
      </div>; })()}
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
            <button className={ghost} onClick={() => { const r = repeatTopup(state, t.id, Date.now(), { termsAccepted: terms }); if (r.error) setMsg(r.error); else { save(r.state); setMsg(`Top-up again: new pending intent ${r.topup!.id} for ${bdt(t.amountBdt)}.`); } }}>Top up again</button>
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
      <h2 className="text-xl font-bold">WhatsApp subscription + payment links</h2>
      <p className="mt-1 text-sm text-muted">
        {normalizeEngine(state).whatsappSub ? `Active until ${new Date(normalizeEngine(state).whatsappSub!.expiresAt).toISOString().slice(0,10)}.` : "No WhatsApp subscription yet."}
        {" "}৳1,000/month, prorated on restart, renewal extends expiry. Activates only after a paid payment link / owner confirm — never faked.
        {normalizeEngine(state).emailQueue.length ? ` ${normalizeEngine(state).emailQueue.length} email(s) queued (SMTP not connected, none sent).` : ""}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-4">
        <select className={input} value={payPurpose} onChange={(e) => setPayPurpose(e.target.value as typeof payPurpose)}>
          <option value="credit">Payment link: credit top-up</option>
          <option value="whatsapp">Payment link: WhatsApp months</option>
        </select>
        <input className={input} type="number" min={1} max={12} value={waMonths} onChange={(e) => setWaMonths(Number(e.target.value))} aria-label="WhatsApp months" />
        <span className="self-center text-sm">{payPurpose === "whatsapp" ? (() => { const q = quoteWhatsappSubscription(state, waMonths); return "error" in q ? q.error : `Due ${bdt(q.dueBdt!)}${q.prorated ? ` (prorated, credit ${bdt(q.remainingCreditBdt!)})` : ""}`; })() : `Due ${bdt(amount || 0)}`}</span>
        <button className={btn} onClick={() => {
          const amt = payPurpose === "whatsapp" ? waMonths * 1000 : amount;
          const r = createPaymentLink([], { userId: "owner-demo", workspaceId: "demo", role: "OWNER" },
            { title: payPurpose === "whatsapp" ? "WhatsApp subscription" : "Credit top-up", amountBdt: amt, purpose: payPurpose, whatsappMonths: payPurpose === "whatsapp" ? waMonths : undefined });
          if (r.error || !r.link || !r.path) { setMsg(r.detail ?? "Payment link failed."); return; }
          setCopyMsg(paylinkCopyMessage(r.link, r.path, window.location.origin));
          setMsg("Payment link created (demo, this browser). Server /pay page resolves links created via the owner-gated API; confirm there activates wallet/WhatsApp.");
        }}>Create payment link + copy message</button>
      </div>
      {copyMsg && <div className="mt-3 rounded-2xl bg-paper p-3 text-sm"><p className="break-words">{copyMsg}</p>
        <button className={`${ghost} mt-2`} onClick={() => navigator.clipboard?.writeText(copyMsg)}>Copy message</button></div>}
      <button className={`${ghost} mt-3`} onClick={() => { const r = whatsappReminder(state); save(r.state); setMsg(r.due ? `WhatsApp renewal reminder due (${r.daysLeft} day(s) left)${r.queued ? " — email queued, not sent (SMTP gated)" : ""}.` : "WhatsApp renewal reminder not due."); }}>Check renewal reminder</button>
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
