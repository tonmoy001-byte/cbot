"use client";
import { useEffect, useState } from "react";
import {
  DEMO_ANALYTICS, LEAD_STATUS_LABELS, SEQUENCES, addBooking, addLead, addManualShipment, applyOptOut,
  broadcastOfferContext, computeAnalytics, createBroadcast, enroll, inWindow, leadStatsGrowth,
  normalizeGrowth, onCustomerReply, onOrderPlaced, runDueBroadcasts, runDueFollowups, searchLeadsGrowth,
  seedGrowth, setBookingStatus, setGrowthSwitch, setLeadPageSwitchGrowth, setLeadStatus, testBroadcast,
  toggleLeadStarGrowth, updateShipment, type FollowupKind, type GrowthState, type Segment, type Shipment,
} from "@/lib/growth";

const card = "min-w-0 rounded-3xl border border-line bg-card p-5";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const btn = "rounded-full bg-moss px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const ghost = "rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-semibold";
const Note = ({ children }: { children: React.ReactNode }) =>
  <p className="mt-4 rounded-2xl bg-paper p-3 text-sm text-muted">{children}</p>;

function useGrowth() {
  const [state, setState] = useState<GrowthState>(() => seedGrowth());
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    try { const raw = localStorage.getItem("cbot-growth-v1"); if (raw) setState(normalizeGrowth(JSON.parse(raw))); } catch {}
    setMounted(true);
  }, []);
  const save = (s: GrowthState) => { setState(s); try { localStorage.setItem("cbot-growth-v1", JSON.stringify(s)); } catch {} };
  return { state, save, mounted };
}

export function GrowthPage() {
  const { state, save, mounted } = useGrowth();
  const [msg, setMsg] = useState("");
  const [kind, setKind] = useState<FollowupKind>("abandoned");
  const [customerId, setCustomerId] = useState("cu1");
  const [bcTitle, setBcTitle] = useState("Eid offer (demo)");
  const [bcMsg, setBcMsg] = useState("Assalamu alaikum! Demo offer for our recent customers. Reply STOP to opt out. (AI assistant)");
  const [segment, setSegment] = useState<Segment>("recent-23h");
  const [lead, setLead] = useState({ name: "", phone: "", interest: "" });
  const [booking, setBooking] = useState({ customer: "", phone: "", service: "Product demo call", date: "", time: "11:00", priceBdt: 0, note: "" });
  const [offer, setOffer] = useState("");
  const [leadSearch, setLeadSearch] = useState("");
  const [pageId, setPageId] = useState("page-demo");
  if (!mounted) return <Note>Loading demo growth…</Note>;
  const now = Date.now();

  const tick = () => {
    const a = runDueFollowups(state);
    const b = runDueBroadcasts(a.state);
    save(b.state);
    setMsg(`Scheduler tick (demo): ${a.sent} follow-up sent-demo, ${a.blocked} blocked, ${b.sent} broadcast processed. No real message sent.`);
  };

  return <div className="mt-6 min-w-0 space-y-4">
    <Note>Phase 6 growth code, demo-labelled. Follow-ups and broadcasts only inside the <b>23-hour window</b> — no cold outreach, opted-out customers always excluded. Courier (Steadfast/Pathao) and SMS are credential-gated <b>not connected</b>; manual tracking works as demo. State saves in this browser only.</Note>
    {msg && <p className="rounded-2xl bg-card p-3 text-sm">{msg}</p>}
    <section className={`${card} flex flex-wrap items-center gap-3 text-sm`}>
      <b>Switches (demo)</b>
      <button className={ghost} onClick={() => save(setGrowthSwitch(state, "followupsEnabled", state.followupsEnabled === false))}>Follow-ups: {state.followupsEnabled === false ? "OFF" : "ON"}</button>
      <button className={ghost} onClick={() => save(setGrowthSwitch(state, "broadcastsEnabled", state.broadcastsEnabled === false))}>Broadcasts: {state.broadcastsEnabled === false ? "OFF" : "ON"}</button>
      <input className="w-36 rounded-xl border border-line bg-paper px-2 py-1.5" value={pageId} onChange={(e) => setPageId(e.target.value)} aria-label="Page id" />
      <button className={ghost} onClick={() => { const on = (state.leadPages ?? []).some((x) => x.pageId === pageId && x.enabled); save(setLeadPageSwitchGrowth(state, pageId, !on)); }}>
        Lead capture {pageId}: {(state.leadPages ?? []).some((x) => x.pageId === pageId && x.enabled) ? "ON" : "OFF (default)"}</button>
      {broadcastOfferContext(state) && <span className="text-muted">Agent context: {broadcastOfferContext(state)}</span>}
    </section>

    <section className={card} id="followups">
      <h2 className="text-xl font-bold">Follow-up sequences</h2>
      <p className="mt-1 text-sm text-muted">Abandoned, unpaid, post-delivery and review sequences stop on customer reply, order placed, or opt-out (STOP).</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-4">
        <select className={input} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
          {state.customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.optedOut ? " · opted out" : inWindow(c, now) ? " · in 23h window" : " · outside window"}</option>)}
        </select>
        <select className={input} value={kind} onChange={(e) => setKind(e.target.value as FollowupKind)}>
          {Object.entries(SEQUENCES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <button className={btn} onClick={() => { const r = enroll(state, customerId, kind); save(r.state); setMsg(r.error ?? `Enrolled in ${SEQUENCES[kind].label} (demo). First step due in ${Math.round(SEQUENCES[kind].steps[0].afterMs / 3600000)}h, only if still in window.`); }}>Enroll (demo)</button>
        <button className={ghost} onClick={tick}>Run scheduler tick (demo)</button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button className={ghost} onClick={() => { save(onCustomerReply(state, customerId)); setMsg("Customer replied (demo): follow-ups stopped, window refreshed."); }}>Simulate reply → stop</button>
        <button className={ghost} onClick={() => { save(onOrderPlaced(state, customerId)); setMsg("Order placed (demo): abandoned/unpaid sequences stopped."); }}>Simulate order → stop</button>
        <button className={ghost} onClick={() => { save(applyOptOut(state, customerId)); setMsg("Opted out (STOP): all follow-ups stopped, broadcasts exclude this customer."); }}>Simulate STOP opt-out</button>
      </div>
      <ul className="mt-3 space-y-2 text-sm">
        {state.enrollments.length === 0 && <li className="text-muted">No enrollments yet.</li>}
        {state.enrollments.map((e) => <li key={e.id} className="rounded-2xl bg-paper p-3">
          <b>{SEQUENCES[e.kind].label}</b> · {state.customers.find((c) => c.id === e.customerId)?.name} · <span className="rounded-full bg-card px-2 py-0.5 text-xs font-bold">{e.status}</span>
          <span className="block text-xs text-muted">Step {Math.min(e.stepIndex + 1, SEQUENCES[e.kind].steps.length)}/{SEQUENCES[e.kind].steps.length} · due {new Date(e.nextDueAt).toLocaleString()}{e.stopReason ? ` · ${e.stopReason}` : ""}</span>
          {e.sentLog.map((s, i) => <span key={i} className="mt-1 block rounded-xl bg-card p-2 text-xs">Sent-demo {new Date(s.at).toLocaleTimeString()}: {s.text}</span>)}
        </li>)}
      </ul>
    </section>

    <section className={card} id="broadcasts">
      <h2 className="text-xl font-bold">Broadcasts — 23h window only</h2>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <input className={input} value={bcTitle} onChange={(e) => setBcTitle(e.target.value)} placeholder="Title" />
        <select className={input} value={segment} onChange={(e) => setSegment(e.target.value as Segment)}>
          <option value="recent-23h">Recent (in 23h window)</option>
          <option value="buyers">Buyers (in window)</option>
          <option value="leads">Leads (in window)</option>
          <option value="all-opted-in">All opted-in (in window)</option>
        </select>
      </div>
      <textarea className={`${input} mt-2`} rows={2} value={bcMsg} onChange={(e) => setBcMsg(e.target.value)} />
      <input className={`${input} mt-2`} placeholder="Offer for agent context (optional, e.g. 20% off earbuds this week)" value={offer} onChange={(e) => setOffer(e.target.value)} />
      <button className={`${btn} mt-2`} onClick={() => {
        const r = createBroadcast(state, { title: bcTitle, message: bcMsg, segment, scheduledAt: Date.now(), offer: offer || undefined, cards: [{ title: bcTitle, buttons: [{ label: "Order now", payload: "ORDER" }, { label: "Details", payload: "DETAILS" }] }] });
        save(r.state); setMsg(r.error ?? `Broadcast scheduled (demo): ${r.broadcast!.recipientIds.length} in-window recipient(s), ${r.broadcast!.excluded} excluded. Send a test first (gate), then run scheduler tick.`);
      }}>Schedule broadcast (demo)</button>
      <ul className="mt-3 space-y-2 text-sm">
        {state.broadcasts.map((b) => <li key={b.id} className="rounded-2xl bg-paper p-3">
          <b>{b.title}</b> · {b.segment} · <span className="rounded-full bg-card px-2 py-0.5 text-xs font-bold">{b.status}</span>
          <span className="block text-xs text-muted">{b.recipientIds.length} recipient(s), {b.excluded} excluded · {b.testSentAt ? "test sent ✓ gate open" : "test-send required"} · {b.note}</span>
          {b.cards?.map((c, i) => <span key={i} className="mt-1 block rounded-xl bg-card p-2 text-xs">Card: {c.title} — {c.buttons.map((x) => x.label).join(" / ")}</span>)}
          {!b.testSentAt && b.status === "scheduled" && <button className={`${ghost} mt-2`} onClick={() => { const r = testBroadcast(state, b.id, "owner (demo)"); save(r.state); setMsg(r.error ?? "Test sent-demo — gate open. Run scheduler tick to send-demo."); }}>Send test (demo)</button>}
        </li>)}
      </ul>
    </section>

    <div className="grid gap-4 lg:grid-cols-2">
      <section className={card} id="leads">
        <h2 className="text-xl font-bold">Leads</h2>
        <p className="mt-1 text-sm text-muted">{(() => { const st = leadStatsGrowth(state); return `${st.total} leads · ${st.starred} starred · ${st.untouched} untouched (24h+)`; })()}</p>
        <input className={`${input} mt-2`} placeholder="Search leads (name/phone/interest)" value={leadSearch} onChange={(e) => setLeadSearch(e.target.value)} />
        <div className="mt-3 grid gap-2">
          <input className={input} placeholder="Name" value={lead.name} onChange={(e) => setLead({ ...lead, name: e.target.value })} />
          <input className={input} placeholder="BD mobile 01XXXXXXXXX" value={lead.phone} onChange={(e) => setLead({ ...lead, phone: e.target.value })} />
          <input className={input} placeholder="Interest" value={lead.interest} onChange={(e) => setLead({ ...lead, interest: e.target.value })} />
          <button className={btn} onClick={() => { const r = addLead(state, lead); save(r.state); setMsg(r.error ?? "Lead added (demo)."); }}>Add lead (demo)</button>
        </div>
        <ul className="mt-3 space-y-2 text-sm">{searchLeadsGrowth(state, leadSearch).map((l) => <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
          <span><button aria-label="Star lead" onClick={() => save(toggleLeadStarGrowth(state, l.id))}>{l.starred ? "★" : "☆"}</button> <b>{l.name}</b> · {l.interest}<span className="block text-xs text-muted">{l.phone} · {l.source}</span></span>
          <select className="rounded-xl border border-line bg-card px-2 py-1 text-sm" value={l.status} onChange={(e) => save(setLeadStatus(state, l.id, e.target.value as typeof l.status))}>
            {(["new", "contacted", "qualified", "won", "lost"] as const).map((s) => <option key={s} value={s}>{LEAD_STATUS_LABELS[s]}</option>)}
          </select></li>)}</ul>
      </section>

      <section className={card} id="bookings">
        <h2 className="text-xl font-bold">Bookings (simple)</h2>
        <p className="mt-1 text-sm text-muted">Product shop first — booking stays simple and human-confirmed, never auto-confirmed.</p>
        <div className="mt-3 grid gap-2">
          <input className={input} placeholder="Customer" value={booking.customer} onChange={(e) => setBooking({ ...booking, customer: e.target.value })} />
          <input className={input} placeholder="BD mobile" value={booking.phone} onChange={(e) => setBooking({ ...booking, phone: e.target.value })} />
          <input className={input} placeholder="Service" value={booking.service} onChange={(e) => setBooking({ ...booking, service: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <input className={input} type="date" value={booking.date} onChange={(e) => setBooking({ ...booking, date: e.target.value })} />
            <input className={input} type="time" value={booking.time} onChange={(e) => setBooking({ ...booking, time: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input className={input} type="number" min={0} placeholder="Price ৳" value={booking.priceBdt || ""} onChange={(e) => setBooking({ ...booking, priceBdt: Number(e.target.value) })} />
            <input className={input} placeholder="Note" value={booking.note} onChange={(e) => setBooking({ ...booking, note: e.target.value })} />
          </div>
          <button className={btn} onClick={() => { const r = addBooking(state, booking); save(r.state); setMsg(r.error ?? `Booking pending (demo) — human confirms.${r.warnings?.length ? " Warning: " + r.warnings.join(" ") : ""}`); }}>Add booking (demo)</button>
        </div>
        <ul className="mt-3 space-y-2 text-sm">{state.bookings.map((b) => <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
          <span><b>{b.service}</b> · {b.customer}<span className="block text-xs text-muted">{b.code ?? b.id} · serial {b.serial ?? "-"} · {b.date} {b.time} · {b.phone}{b.priceBdt ? ` · ৳${b.priceBdt}` : ""}{b.note ? ` · ${b.note}` : ""}</span></span>
          <select className="rounded-xl border border-line bg-card px-2 py-1 text-sm" value={b.status} onChange={(e) => save(setBookingStatus(state, b.id, e.target.value as typeof b.status))}>
            {["pending", "confirmed", "cancelled", "no-show"].map((s) => <option key={s}>{s}</option>)}
          </select></li>)}</ul>
      </section>
    </div>

    <section className={card} id="courier">
      <h2 className="text-xl font-bold">Courier + SMS</h2>
      <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
        {[["Steadfast", "not connected — owner API key + secret needed"], ["Pathao", "not connected — owner client credentials needed"], ["SMS", "not connected — owner API key + sender ID needed"]].map(([n, s]) =>
          <p key={n} className="rounded-2xl bg-paper p-3"><b>{n}</b><span className="block text-xs text-muted">{s}. Adapter code is ready and fail-closed; no consignment/SMS is faked.</span></p>)}
      </div>
      <button className={`${ghost} mt-3`} onClick={() => save(addManualShipment(state, "ORD-DEMO-2", "", "cu2"))}>Add manual shipment (demo)</button>
      <ul className="mt-3 space-y-2 text-sm">{state.shipments.map((sh) => <li key={sh.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
        <span><b>{sh.trackingCode}</b> · {sh.courier} · order {sh.orderId}<span className="block text-xs text-muted">Updated {new Date(sh.updatedAt).toLocaleString()} · delivered triggers post-delivery + review follow-ups</span></span>
        <select className="rounded-xl border border-line bg-card px-2 py-1 text-sm" value={sh.status}
          onChange={(e) => { save(updateShipment(state, sh.id, e.target.value as Shipment["status"])); if (e.target.value === "delivered") setMsg("Delivered (demo): post-delivery check + review request enrolled, window rules still apply."); }}>
          {["created", "picked", "in-transit", "delivered", "returned"].map((s) => <option key={s}>{s}</option>)}
        </select></li>)}</ul>
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">Activity (demo)</h2>
      <ul className="mt-2 space-y-1 text-sm text-muted">{state.log.slice(0, 8).map((l, i) => <li key={i}>· {l}</li>)}</ul>
    </section>
  </div>;
}

export function AnalyticsPage() {
  const a = computeAnalytics(DEMO_ANALYTICS);
  const cards: [string, string, string][] = [
    ["Conversations", String(a.conversations), `${a.customerMessages} customer messages (demo)`],
    ["AI replies", String(a.aiReplies), `${a.savedReplies} saved replies free (demo)`],
    ["Handover rate", `${a.handoverRatePct}%`, `${a.handovers} handovers (demo)`],
    ["Orders", String(a.orders), `${a.delivered} delivered · conversion ${a.conversionPct}% (demo)`],
    ["Revenue", `৳${a.revenueBdt.toLocaleString()}`, `avg order ৳${a.avgOrderBdt.toLocaleString()}, cancelled excluded (demo)`],
    ["Credits", `${a.creditsSpent} spent`, `${a.creditsBalance} balance · ${a.costPerOrderCredits} credits/order (demo)`],
    ["Leads", String(a.leads), "demo data"],
    ["Bookings", String(a.bookings), "demo data"],
  ];
  return <div className="mt-6 min-w-0 space-y-4">
    <Note>Phase 6 analytics from <b>labelled demo data</b> — maths is real code, numbers are sample only, not shop results. Live analytics need database + connected channel.</Note>
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map(([label, value, sub]) => <div key={label} className={card}>
        <p className="text-sm text-muted">{label}</p>
        <p className="mt-1 text-3xl font-black">{value}</p>
        <p className="mt-1 text-xs text-muted">{sub}</p>
      </div>)}
    </section>
    <section className={card}>
      <h2 className="text-xl font-bold">How to read this</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
        <li>Conversion = orders ÷ conversations. Handover rate = handovers ÷ conversations.</li>
        <li>Revenue excludes cancelled orders. Cost per order = credits spent ÷ orders.</li>
        <li>Saved replies cost 0 credits; AI reply 1, photo 2, voice 3 (proposed pricing).</li>
      </ul>
    </section>
  </div>;
}
