"use client";
import { useEffect, useMemo, useState } from "react";
import { bdt, seedBrain, suggestSavedReply, type Brain } from "@/lib/catalog";
import {
  applyAutoSuggest, applyPayload, autoRevert, createOrder, flushBatch, humanReply, markDone, markRead, newCustomerConversation, receiveMessage, sendSavedReply,
  seedEngine, setMode, setOrderStatus, type EngineState, type Message, type Order,
} from "@/lib/conversation";
import { normalizeWelcome, slashMatches } from "@/lib/sequence";
import { MockMediaAdapters, processPhoto, processVoice } from "@/lib/media";
import { normalizeEngine, usageCsv } from "@/lib/billing";
import { REASON_CHIPS, publishInstruction, recordFeedback, seedTeachState, setCorrection, teachExamples, type ReasonChipId } from "@/lib/teach";

function useEngine() {
  const [state, setState] = useState<EngineState>(() => seedEngine());
  const [brain, setBrain] = useState<Brain>(seedBrain);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("cbot-engine-v1");
      const welcomeRaw = localStorage.getItem("cbot-welcome-v1");
      if (raw) { const e = normalizeEngine(JSON.parse(raw)); if (welcomeRaw) e.welcome = normalizeWelcome(JSON.parse(welcomeRaw)); setState(e); }
      else if (welcomeRaw) setState({ ...seedEngine(), welcome: normalizeWelcome(JSON.parse(welcomeRaw)) });
      const b = localStorage.getItem("cbot-brain-v1");
      if (b) setBrain(JSON.parse(b));
      fetch("/api/orders?brain=1").then((r) => r.json()).then((d) => { if (d.brain) setBrain(d.brain); }).catch(() => {});
    } catch {}
    setMounted(true);
  }, []);
  const save = (s: EngineState) => { setState(s); try { localStorage.setItem("cbot-engine-v1", JSON.stringify(s)); } catch {} };
  const saveBrain = (b: Brain) => { setBrain(b); try { localStorage.setItem("cbot-brain-v1", JSON.stringify(b)); } catch {}
    fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "brain", brain: b }) }).catch(() => {}); };
  return { state, save, brain, saveBrain, mounted };
}
const card = "min-w-0 rounded-3xl border border-line bg-card p-5";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const btn = "rounded-full bg-moss px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const ghost = "rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-semibold";
function Note({ children }: { children: React.ReactNode }) { return <p className="mt-4 rounded-2xl bg-paper p-3 text-sm text-muted">{children}</p>; }
const time = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });


function MessageBubble({ m, onTap }: { m: Message; onTap: (payload: string) => void }) {
  const o = m.outbound;
  if (o?.kind === "cards") return <div className="max-w-[96%]">
    <div className="flex gap-2 overflow-x-auto pb-1">{o.cards.map((c) =>
      <article key={c.title} className="w-52 shrink-0 rounded-2xl border border-line bg-paper p-3">
        <div className="flex h-20 items-center justify-center rounded-xl bg-card text-sm font-black">{c.imageUrl ? "Photo" : "No photo yet"}</div>
        <h4 className="mt-2 text-sm font-bold">{c.title}</h4><p className="text-xs text-muted">{c.subtitle}</p>
        <div className="mt-2 space-y-1">{c.buttons.map((b) => b.url
          ? <a key={b.title} href={b.url} className="block rounded-full bg-moss px-3 py-1.5 text-center text-xs font-bold text-white">{b.title}</a>
          : <button key={b.title} onClick={() => b.payload && onTap(b.payload)} className="block w-full rounded-full bg-moss px-3 py-1.5 text-xs font-bold text-white">{b.title}</button>)}</div>
      </article>)}</div>
    <p className="mt-1 text-xs opacity-70">cbot card · {m.meta}</p></div>;
  if (o?.kind === "quick-replies") return <div className="max-w-[92%]">
    <p className="rounded-2xl bg-paper p-3 text-sm">{o.text}</p>
    <div className="mt-2 flex flex-wrap gap-1.5">{o.replies.map((r) =>
      <button key={r.payload} onClick={() => onTap(r.payload)} className="rounded-full border border-moss px-3 py-1 text-xs font-bold">{r.title}</button>)}</div>
    <p className="mt-1 text-xs opacity-70">cbot · {m.meta}</p></div>;
  if (o?.kind === "media") return <div className="max-w-[92%] rounded-2xl bg-paper p-3 text-sm">
    <b>{o.media}</b><p className="mt-1 break-words">{o.caption ?? o.url}</p>
    <p className="mt-1 text-xs opacity-70">cbot · {m.meta}</p></div>;
  return <div className={`max-w-[92%] rounded-2xl p-3 text-sm ${m.from === "customer" ? "bg-paper" : m.from === "system" ? "mx-auto bg-paper text-center text-muted" : "ml-auto bg-moss text-white"}`}>
    <p className="whitespace-pre-wrap break-words">{m.text}</p>
    <p className="mt-1 text-xs opacity-70">{m.from} · {time(m.at)}{m.meta ? ` · ${m.meta}` : ""}</p></div>;
}

export function InboxPage() {
  const { state, save, brain, saveBrain, mounted } = useEngine();
  const [tab, setTab] = useState<"needs-you" | "chats" | "unread" | "done">("chats");
  const [activeId, setActiveId] = useState("c1");
  const [sim, setSim] = useState("");
  const [human, setHuman] = useState("");
  const [failNext, setFailNext] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [order, setOrder] = useState({ productId: "p1", qty: "1", zone: "", discountReq: "0", name: "", phone: "", address: "", variant: "", offerCode: "" });
  const [orderMsg, setOrderMsg] = useState("");
  const [teachMsg, setTeachMsg] = useState("");
  const [downFor, setDownFor] = useState<string | null>(null);
  const [reasons, setReasons] = useState<ReasonChipId[]>([]);
  const [correction, setCorrectionText] = useState("");

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  // auto flush due batches + auto-revert
  useEffect(() => {
    let s = autoRevert(state, now);
    for (const c of s.conversations) {
      if (c.batchDueAt !== null && now >= c.batchDueAt && c.pendingIds.length) {
        s = flushBatch(s, brain, c.id, now, { failAi: failNext });
        if (failNext) setFailNext(false);
      }
    }
    if (s !== state) save(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);

  const list = useMemo(() => state.conversations.filter((c) =>
    tab === "chats" ? c.status !== "done" : tab === "needs-you" ? c.status === "needs-you" : tab === "unread" ? c.unread > 0 : c.status === "done"), [state, tab]);
  const active = state.conversations.find((c) => c.id === activeId) ?? state.conversations[0];
  const countdown = active?.batchDueAt ? Math.max(0, Math.ceil((active.batchDueAt - now) / 1000)) : null;
  const sendSim = (text: string) => { if (!text.trim() || !active) return; save(receiveMessage(state, active.id, text.trim())); setSim(""); };
  const mockMedia = new MockMediaAdapters();
  const sendPhoto = async (label: string) => { if (!active) return; const r = await processPhoto(state, brain, active.id, { mockLabel: label }, mockMedia.vision); save(r.state); };
  const sendVoice = async (label: string) => { if (!active) return; const r = await processVoice(state, brain, active.id, { mockLabel: label }, mockMedia.stt); save(r.state); };
  const placeOrder = () => {
    const r = createOrder(state, brain, { conversationId: active.id, productId: order.productId, qty: Number(order.qty) || 1, zone: order.zone || undefined, discountReq: Number(order.discountReq) || 0, name: order.name, phone: order.phone, address: order.address, variant: order.variant || undefined, offerCode: order.offerCode || undefined, origin: window.location.origin });
    saveBrain({ ...brain }); // persist decremented stock to shared brain
    if (r.error) { setOrderMsg(r.error); return; }
    save(r.state); setOrderMsg(`Order ${r.order!.id} created (demo), total ${bdt(r.order!.total)} COD. See Orders page.`);
  };

  const lastCustomer = [...(active?.messages ?? [])].reverse().find((m) => m.from === "customer");
  const suggestion = state.autoSuggest !== false && lastCustomer ? suggestSavedReply(lastCustomer.text, brain) : null;
  const teach = state.teach ?? seedTeachState();
  const thumb = (m: Message, t: "up" | "down") => {
    const customerText = [...active.messages.slice(0, active.messages.indexOf(m))].reverse().find((x) => x.from === "customer")?.text ?? "";
    if (t === "down" && downFor !== m.id) { setDownFor(m.id); setReasons([]); setCorrectionText(m.text); setTeachMsg("Pick a reason chip, edit the correction, then Save teach."); return; }
    let r = recordFeedback(teach, { messageId: m.id, conversationId: active.id, customerText, botReply: m.text, thumb: t, reasons });
    if (r.error) { setTeachMsg(r.error); return; }
    if (t === "down") {
      const c = setCorrection(r.state, r.feedback!.id, correction);
      if (c.error) { setTeachMsg(c.error); return; }
      r = { state: c.state, feedback: r.feedback };
    }
    save({ ...state, teach: r.state }); setDownFor(null);
    setTeachMsg(t === "up" ? "Thumbs up saved — approved example." : "Correction saved — publish teach to update instruction examples.");
  };
  const publishTeach = () => {
    const r = publishInstruction(teach, { baseInstruction: brain.instructions ?? "" });
    if (r.error) { setTeachMsg(r.error); return; }
    save({ ...state, teach: r.state });
    saveBrain({ ...brain, instructions: r.version!.instruction,
      instructionExamples: teachExamples(r.state).map((e) => ({ customer: e.customerText, reply: e.reply })) });
    setTeachMsg(`Teach published as instruction v${r.version!.version} — examples now affect replies.`);
  };

  if (!mounted) return <Note>Loading demo inbox…</Note>;
  if (!active) return <Note>No conversations.</Note>;
  return <div className="mt-6 min-w-0 space-y-4">
    <Note>Simulator: new customer first message e welcome sequence free jay, product reply er pore card ashe, card/category button tap kora jay. Saved reply picker: human reply box e / likhun. State saves in this browser.</Note>
    <section className={`${card} flex flex-wrap items-center gap-3 text-sm`}>
      <b>Credits: {state.credits}</b><span className="text-muted">Trial {state.trialDaysLeft} days (demo)</span>
      <span className={`rounded-full px-2 py-1 text-xs font-bold ${state.assistantStopped ? "bg-signal text-white" : "bg-paper"}`}>{state.assistantStopped ? "Assistant STOPPED (demo)" : "Assistant on (demo)"}</span>
      <button className={ghost} onClick={() => save({ ...state, assistantStopped: !state.assistantStopped })}>{state.assistantStopped ? "Restart assistant (demo)" : "Stop assistant — trial ended (demo)"}</button>
      <label className="flex items-center gap-2"><input type="checkbox" checked={failNext} onChange={(e) => setFailNext(e.target.checked)} /> Fail next AI job (test no-charge)</label>
      <button className={ghost} onClick={() => { localStorage.removeItem("cbot-engine-v1"); save(seedEngine()); }}>Reset demo</button>
      <button className={btn} onClick={() => { const r = newCustomerConversation(state); save(receiveMessage(r.state, r.id, "hi")); setActiveId(r.id); setTab("chats"); }}>New customer: first “hi”</button>
      <a className={ghost} href="/dashboard/welcome">Edit welcome sequence</a>
    </section>
    <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[300px_minmax(0,1fr)_300px]">
      <section className={card}>
        <div className="flex flex-wrap gap-2">{([["needs-you", "Needs you"], ["chats", "Chats"], ["unread", "Unread"], ["done", "Done"]] as const).map(([k, label]) =>
          <button key={k} className={tab === k ? btn : ghost} onClick={() => setTab(k)}>{label}</button>)}</div>
        <ul className="mt-4 space-y-2">{list.map((c) => <li key={c.id}>
          <button className={`w-full rounded-2xl p-3 text-left text-sm ${c.id === active.id ? "border border-moss bg-tint text-ink" : "border border-transparent bg-paper hover:border-line"}`} onClick={() => { setActiveId(c.id); save(markRead(state, c.id)); }}>
            <span className="flex flex-wrap items-center justify-between gap-2"><b>{c.customer}</b>{c.unread > 0 && <span className="rounded-full bg-moss px-2 py-0.5 text-xs font-bold text-white">{c.unread} unread</span>}</span>
            <span className="mt-1 block truncate opacity-80">{c.messages.at(-1)?.text}</span>
            <span className="mt-1 block text-xs opacity-70">{c.channel} · {c.mode === "ai" ? "AI mode" : "Human mode"} · {c.status}{c.pendingIds.length ? ` · batching ${c.pendingIds.length}` : ""}</span>
          </button></li>)}
          {list.length === 0 && <li className="rounded-2xl bg-paper p-3 text-sm text-muted">Nothing here.</li>}
        </ul>
      </section>
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="text-xl font-bold">{active.customer}</h2>
            <p className="text-sm text-muted">{active.channel} · {active.mode === "ai" ? "AI handling" : `Human handling${active.handoverReason ? ` (${active.handoverReason})` : ""}`}
            {active.autoRevertAt && active.mode === "human" ? ` · auto-revert ${time(active.autoRevertAt)}` : ""}</p></div>
          <div className="flex flex-wrap gap-2">
            {active.mode === "ai"
              ? <button className={ghost} onClick={() => save(setMode(state, active.id, "human"))}>Take over (human)</button>
              : <button className={ghost} onClick={() => save(setMode(state, active.id, "ai"))}>Back to AI</button>}
            <button className={ghost} onClick={() => save(markDone(state, active.id))}>Mark done</button>
          </div>
        </div>
        <div className="mt-4 space-y-3">{active.messages.map((m) => <div key={m.id}>
          <MessageBubble m={m} onTap={(payload) => save(applyPayload(state, brain, active.id, payload, Date.now(), window.location.origin))} />
          {(m.from === "cbot" || m.from === "human") && <div className="mt-1 flex flex-wrap items-center gap-2">
            <button className={ghost} aria-label="Thumbs up" onClick={() => thumb(m, "up")}>👍 Teach</button>
            <button className={ghost} aria-label="Thumbs down" onClick={() => thumb(m, "down")}>👎 Teach</button>
            {teach.feedback.find((f) => f.messageId === m.id) && <span className="text-xs text-muted">{teach.feedback.find((f) => f.messageId === m.id)!.status}</span>}
          </div>}
          {downFor === m.id && <div className="mt-2 rounded-2xl bg-paper p-3">
            <div className="flex flex-wrap gap-1.5">{REASON_CHIPS.map((c) =>
              <button key={c.id} className={reasons.includes(c.id) ? btn : ghost} aria-pressed={reasons.includes(c.id)}
                onClick={() => setReasons(reasons.includes(c.id) ? reasons.filter((x) => x !== c.id) : [...reasons, c.id])}>{c.label}</button>)}</div>
            <textarea className={`${input} mt-2`} rows={3} value={correction} onChange={(e) => setCorrectionText(e.target.value)} aria-label="Corrected reply" />
            <button className={`${btn} mt-2`} onClick={() => thumb(m, "down")}>Save teach correction</button>
          </div>}
        </div>)}</div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className={ghost} onClick={publishTeach}>Publish teach (instruction examples)</button>
          <span className="text-xs text-muted">Teach examples: {teachExamples(teach).length}</span>
        </div>
        {teachMsg && <p className="mt-2 rounded-2xl bg-paper p-3 text-sm" role="status">{teachMsg}</p>}
        {countdown !== null && <p className="mt-4 rounded-2xl bg-paper p-3 text-sm font-semibold">Batching {active.pendingIds.length} message(s) — AI replies in {countdown}s (15s wait). <button className={`${ghost} ml-2`} onClick={() => { save(flushBatch(state, brain, active.id, Date.now(), { failAi: failNext })); setFailNext(false); }}>Flush now (demo)</button></p>}
        <h3 className="mt-5 font-bold">Simulate customer message</h3>
        <div className="mt-2 flex flex-wrap gap-2">{["hi", "earbuds dam koto?", "product dekhte chai", "delivery time koto?", "iPhone price koto?", "T-shirt L size ache?", "warranty ache?"].map((s) =>
          <button key={s} className={ghost} onClick={() => sendSim(s)}>{s}</button>)}</div>
        <h3 className="mt-5 font-bold">Simulate photo / voice (mock providers, labelled)</h3>
        <p className="mt-1 text-sm text-muted">Photo job 2 credits, voice job 3 credits, failed job 0. Low-confidence photo hands over without naming a product. Voice reply is text — no TTS.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button className={ghost} onClick={() => sendPhoto("earbuds photo")}>Photo: earbuds</button>
          <button className={ghost} onClick={() => sendPhoto("blurry photo")}>Photo: blurry (low confidence)</button>
          <button className={ghost} onClick={() => sendPhoto("unknown shoe photo")}>Photo: unknown product</button>
          <button className={ghost} onClick={() => sendPhoto("fail photo")}>Photo: provider fails</button>
          <button className={ghost} onClick={() => sendVoice("voice price")}>Voice: dam koto?</button>
          <button className={ghost} onClick={() => sendVoice("voice order")}>Voice: full order</button>
          <button className={ghost} onClick={() => sendVoice("voice fail")}>Voice: STT fails</button>
        </div>
        <div className="mt-3 flex gap-2"><input className={input} placeholder="Customer message (simulated)" value={sim} onChange={(e) => setSim(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendSim(sim)} /><button className={btn} onClick={() => sendSim(sim)}>Receive</button></div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={state.autoSuggest !== false}
              onChange={(e) => save({ ...state, autoSuggest: e.target.checked })} /> Auto-suggest saved reply</label>
          {suggestion && <button className={btn} onClick={() => { const r = applyAutoSuggest(state, brain, active.id, Date.now(), window.location.origin); if (r.error) setTeachMsg(r.error); else save(r.state); }}>
            {suggestion.chip} — send (free)</button>}
        </div>
        {slashMatches(human, brain.savedReplies).length > 0 &&
          <div className="mt-3 space-y-1" aria-label="Saved reply picker">
            {slashMatches(human, brain.savedReplies).map((r) =>
              <button key={r.id} className="block w-full rounded-xl bg-paper px-3 py-2 text-left text-sm"
                onClick={() => { const res = sendSavedReply(state, brain, active.id, r.id, {}, Date.now(), window.location.origin); if (res.error) setTeachMsg(res.error); else { save(res.state); setHuman(""); } }}>
                <b>/{r.shortcut ?? r.trigger}</b> · {r.name ?? r.trigger} · {r.scope ?? "shared"}{(r.productIds?.length ?? 0) > 0 ? ` · ${r.productIds!.length} product card(s)` : ""} — {r.answer}</button>)}
          </div>}
        <div className="mt-3 flex gap-2"><input className={input} placeholder="Human reply — / likhle saved replies (any mode)" value={human} onChange={(e) => setHuman(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && human.trim() && !human.startsWith("/")) { save(humanReply(state, active.id, human.trim())); setHuman(""); } }} />
          <button className={btn} onClick={() => { if (human.trim() && !human.startsWith("/")) { save(humanReply(state, active.id, human.trim())); setHuman(""); } }}>Reply as human</button></div>
        <h3 className="mt-6 font-bold">Create order from this chat (demo COD)</h3>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <select className={input} value={order.productId} onChange={(e) => setOrder({ ...order, productId: e.target.value })}>{brain.products.map((p) => <option key={p.id} value={p.id}>{p.name} — {bdt(p.priceBdt)} (stock {p.stock})</option>)}</select>
          <input className={input} placeholder="Qty" inputMode="numeric" value={order.qty} onChange={(e) => setOrder({ ...order, qty: e.target.value })} />
          <select className={input} value={order.zone} onChange={(e) => setOrder({ ...order, zone: e.target.value })}><option value="">Zone unset — charge later</option>{brain.delivery.map((d) => <option key={d.id}>{d.zone}</option>)}</select>
          <input className={input} placeholder="Variant (if any)" value={order.variant} onChange={(e) => setOrder({ ...order, variant: e.target.value })} />
          <input className={input} placeholder="Offer code (optional)" value={order.offerCode} onChange={(e) => setOrder({ ...order, offerCode: e.target.value })} />
          <input className={input} placeholder="Discount asked BDT (cap in code)" inputMode="numeric" value={order.discountReq} onChange={(e) => setOrder({ ...order, discountReq: e.target.value })} />
          <input className={input} placeholder="Customer name" value={order.name} onChange={(e) => setOrder({ ...order, name: e.target.value })} />
          <input className={input} placeholder="Phone 01XXXXXXXXX" value={order.phone} onChange={(e) => setOrder({ ...order, phone: e.target.value })} />
          <input className={`${input} sm:col-span-2`} placeholder="Address" value={order.address} onChange={(e) => setOrder({ ...order, address: e.target.value })} />
          <button className={btn} onClick={placeOrder}>Create order</button>
        </div>
        {orderMsg && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm">{orderMsg}</p>}
      </section>
      <aside className={card} aria-label="Customer and activity">
        <h3 className="font-bold">Customer</h3>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-muted">Name</dt><dd className="font-semibold">{active.customer}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Channel</dt><dd className="font-semibold">{active.channel}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Handling</dt><dd className="font-semibold">{active.mode === "ai" ? "AI" : "Human"}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Status</dt><dd className="font-semibold">{active.status}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Unread</dt><dd className="font-semibold">{active.unread}</dd></div>
        </dl>
        <h3 className="mt-6 font-bold">Unknown questions</h3>
        <ul className="mt-2 space-y-2 text-sm">{(state.unknowns ?? brain.unknowns ?? []).slice(0, 6).map((u) =>
          <li key={u.key} className="rounded-[10px] bg-paper p-3">{u.question} <span className="text-muted">× {u.count} · {u.status}</span></li>)}
          {(state.unknowns ?? brain.unknowns ?? []).length === 0 && <li className="rounded-[10px] bg-paper p-3 text-muted">None recorded. Resolve in Knowledge page.</li>}</ul>
        <h3 className="mt-6 font-bold">Notifications + activity</h3>
        <ul className="mt-2 max-h-[420px] space-y-2 overflow-auto text-sm">{state.feed.slice(0, 12).map((f) =>
          <li key={f.id} className="rounded-[10px] bg-paper p-3"><span className="text-xs font-semibold text-muted">{f.kind} · {time(f.at)}</span><span className="block break-words">{f.text}</span></li>)}
          {state.feed.length === 0 && <li className="rounded-[10px] bg-paper p-3 text-muted">No activity yet.</li>}</ul>
      </aside>
    </div>
  </div>;
}

export function OrdersPage() {
  const { state, save, brain, saveBrain, mounted } = useEngine();
  if (!mounted) return <Note>Loading demo orders…</Note>;
  return <div className="mt-6 space-y-4">
    <Note>Demo orders from simulated inbox. Totals computed in code with discount cap. No courier/payment connected.</Note>
    {state.orders.length === 0 && <section className={card}><h2 className="font-bold">No orders yet</h2><p className="mt-1 text-sm text-muted">Create one from Inbox → Create order from this chat.</p></section>}
    <section className="grid gap-4 md:grid-cols-2">{state.orders.map((o) => <article key={o.id} className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{o.id}</h2><span className="rounded-full bg-paper px-2 py-1 text-xs font-bold">{o.status}</span></div>
      <p className="mt-2 text-sm">{o.productName} × {o.qty}</p>
      <p className="text-sm text-muted">{o.customer} · {o.phone}<span className="block break-words">{o.address} · {o.zone}</span></p>
      <dl className="mt-3 space-y-1 text-sm">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{bdt(o.subtotal)}</dd></div>
        <div className="flex justify-between"><dt>Delivery</dt><dd>{o.delivery === null ? "charge later (zone unset)" : o.delivery === 0 ? "free" : bdt(o.delivery)}</dd></div>
        <div className="flex justify-between"><dt>Discount (capped)</dt><dd>−{bdt(o.discount)}</dd></div>
        <div className="flex justify-between text-base font-black"><dt>Total COD</dt><dd>{bdt(o.total)}</dd></div>
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">{(["pending", "confirmed", "shipped", "delivered", "cancelled"] as Order["status"][]).map((st) =>
        <button key={st} className={o.status === st ? btn : ghost} onClick={() => { save(setOrderStatus(state, o.id, st, Date.now(), brain)); saveBrain({ ...brain }); }}>{st}</button>)}</div>
    </article>)}</section>
  </div>;
}

export function LedgerPage() {
  const { state, mounted } = useEngine();
  if (!mounted) return <Note>Loading demo ledger…</Note>;
  return <div className="mt-6 space-y-4">
    <Note>Demo credit ledger. 1 credit = ৳1 proposed. Saved reply 0, AI reply 1, photo job 2, voice job 3, failed/stopped 0. Top-up on Billing page (Phase 5, credential-gated).</Note>
    <section className={`${card} flex flex-wrap items-center gap-4`}>
      <div><p className="text-sm text-muted">Balance</p><p className="text-4xl font-black">{state.credits} credits</p></div>
      <div><p className="text-sm text-muted">Trial</p><p className="text-xl font-bold">{state.trialDaysLeft} days left (demo)</p></div>
      <div><p className="text-sm text-muted">Assistant</p><p className="text-xl font-bold">{state.assistantStopped ? "Stopped" : "On"} (demo)</p></div>
      <a className={ghost} href="/dashboard/billing">Top up credits</a>
      <button className={ghost} onClick={() => { const blob = new Blob([usageCsv(state.ledger)], { type: "text/csv" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "cbot-usage.csv"; a.click(); URL.revokeObjectURL(a.href); }}>Download usage CSV</button>
    </section>
    <section className={card}><h2 className="text-xl font-bold">Usage lines</h2>
      {state.ledger.length === 0 && <p className="mt-3 text-sm text-muted">No usage yet. Send a simulated message in Inbox and flush the batch.</p>}
      <ul className="mt-3 space-y-2 text-sm">{state.ledger.map((l) =>
        <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
          <span className="min-w-0"><b>{l.type}</b> · {l.note}<span className="block text-xs text-muted">{new Date(l.at).toLocaleString()}</span></span>
          <span className="font-bold">{l.type === "topup" ? "+" : "−"}{l.credits} · balance {l.balanceAfter}</span>
        </li>)}</ul></section>
    <section className={card}><h2 className="text-xl font-bold">Activity + notifications</h2>
      <ul className="mt-3 space-y-2 text-sm">{state.feed.map((f) =>
        <li key={f.id} className="rounded-2xl bg-paper p-3"><span className="text-xs font-bold uppercase text-muted">{f.kind} · {time(f.at)}</span><span className="block break-words">{f.text}</span></li>)}</ul></section>
  </div>;
}
