"use client";
import { useEffect, useState } from "react";
import { answer, answerHealth, bdt, mockIndex, seedBrain, type Brain, type Product } from "@/lib/catalog";

function useBrain() {
  const [brain, setBrain] = useState<Brain>(seedBrain);
  useEffect(() => { try { const raw = localStorage.getItem("cbot-brain-v1"); if (raw) setBrain(JSON.parse(raw)); } catch {} }, []);
  const save = (b: Brain) => { setBrain(b); try { localStorage.setItem("cbot-brain-v1", JSON.stringify(b)); } catch {} };
  return { brain, save };
}
const card = "rounded-3xl border border-line bg-card p-5";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const btn = "rounded-full bg-moss px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const ghost = "rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-semibold";
function Note({ children }: { children: React.ReactNode }) { return <p className="mt-4 rounded-2xl bg-paper p-3 text-sm text-muted">{children}</p>; }

export function ProductsPage() {
  const { brain, save } = useBrain();
  const [form, setForm] = useState({ name: "", price: "", category: "Audio", stock: "0", sku: "" });
  const [cat, setCat] = useState("");
  const add = () => { if (!form.name || !form.price) return; const p: Product = { id: `p${Date.now()}`, sku: form.sku || `DEMO-${brain.products.length + 1}`, name: form.name, aliases: [form.name.toLowerCase()], category: form.category, priceBdt: Number(form.price), stock: Number(form.stock), variants: [], photoLabel: form.name.slice(0, 2).toUpperCase() }; save({ ...brain, products: [...brain.products, p] }); setForm({ name: "", price: "", category: "Audio", stock: "0", sku: "" }); };
  const patch = (id: string, fn: (p: Product) => Product) => save({ ...brain, products: brain.products.map((p) => p.id === id ? fn(p) : p) });
  return <div className="mt-6 space-y-4">
    <Note>Phase 1 demo: edits save to this browser only (localStorage). No database, no photo upload yet — photo is a placeholder tile.</Note>
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{brain.products.map((p) => <article key={p.id} className={card}>
      <div className="flex gap-3"><div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-moss text-xl font-black text-white" aria-label="Photo placeholder">{p.photoLabel}</div>
      <div className="min-w-0"><h2 className="break-words font-bold">{p.name}</h2><p className="text-sm text-muted">{p.sku} · {p.category}</p><p className="mt-1 text-xl font-black">{bdt(p.priceBdt)}</p></div></div>
      <p className="mt-3 text-sm">Stock: <b>{p.stock}</b> {p.stock === 0 && <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-bold text-signal">stock out</span>}</p>
      {p.variants.length > 0 && <ul className="mt-2 space-y-1 text-sm">{p.variants.map((v) => <li key={v.label} className="flex items-center justify-between gap-2"><span>{v.label}: {v.stock}</span><span className="flex gap-1"><button className={ghost} onClick={() => patch(p.id, (x) => ({ ...x, variants: x.variants.map((y) => y.label === v.label ? { ...y, stock: Math.max(0, y.stock - 1) } : y), stock: Math.max(0, x.stock - 1) }))}>−</button><button className={ghost} onClick={() => patch(p.id, (x) => ({ ...x, variants: x.variants.map((y) => y.label === v.label ? { ...y, stock: y.stock + 1 } : y), stock: x.stock + 1 }))}>+</button></span></li>)}</ul>}
      <div className="mt-3 flex flex-wrap gap-2"><button className={ghost} onClick={() => patch(p.id, (x) => ({ ...x, stock: Math.max(0, x.stock - 1) }))}>Stock −</button><button className={ghost} onClick={() => patch(p.id, (x) => ({ ...x, stock: x.stock + 1 }))}>Stock +</button><button className={ghost} onClick={() => save({ ...brain, products: brain.products.filter((x) => x.id !== p.id) })}>Delete</button></div>
    </article>)}</section>
    <section className={`${card} grid gap-3 sm:grid-cols-2 lg:grid-cols-3`}>
      <h2 className="font-bold sm:col-span-2 lg:col-span-3">Add product (demo)</h2>
      <input className={input} placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <input className={input} placeholder="Price BDT" inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
      <input className={input} placeholder="SKU (optional)" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
      <select className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{brain.categories.map((c) => <option key={c}>{c}</option>)}</select>
      <input className={input} placeholder="Stock" inputMode="numeric" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
      <button className={btn} onClick={add}>Add product</button>
      <div className="flex gap-2 sm:col-span-2"><input className={input} placeholder="New category" value={cat} onChange={(e) => setCat(e.target.value)} /><button className={ghost} onClick={() => { if (cat) { save({ ...brain, categories: [...brain.categories, cat] }); setCat(""); } }}>Add category</button></div>
      <p className="text-sm text-muted">Categories: {brain.categories.join(" · ")}</p>
    </section>
  </div>;
}

export function KnowledgePage() {
  const { brain, save } = useBrain();
  const [q, setQ] = useState(""); const [a, setA] = useState(""); const [t, setT] = useState(""); const [ta, setTa] = useState("");
  return <div className="mt-6 grid gap-4 lg:grid-cols-2">
    <section className={card}><h2 className="text-xl font-bold">Knowledge FAQ</h2><Note>Agent answers only from these entries + catalog. Demo local save.</Note>
      <ul className="mt-4 space-y-3">{brain.knowledge.map((k) => <li key={k.id} className="rounded-2xl bg-paper p-3 text-sm"><b>{k.question}</b><p className="mt-1">{k.answer}</p><button className={`${ghost} mt-2`} onClick={() => save({ ...brain, knowledge: brain.knowledge.filter((x) => x.id !== k.id) })}>Delete</button></li>)}</ul>
      <div className="mt-4 grid gap-2"><input className={input} placeholder="Question" value={q} onChange={(e) => setQ(e.target.value)} /><textarea className={input} placeholder="Answer" value={a} onChange={(e) => setA(e.target.value)} /><button className={btn} onClick={() => { if (q && a) { save({ ...brain, knowledge: [...brain.knowledge, { id: `k${Date.now()}`, question: q, answer: a, keywords: q.toLowerCase().split(/\s+/) }] }); setQ(""); setA(""); } }}>Add FAQ</button></div></section>
    <section className={card}><h2 className="text-xl font-bold">Saved replies</h2><Note>Matched before AI. Free — mock credit 0.</Note>
      <ul className="mt-4 space-y-3">{brain.savedReplies.map((s) => <li key={s.id} className="rounded-2xl bg-paper p-3 text-sm"><b>Trigger: {s.trigger}</b><p className="mt-1">{s.answer}</p><button className={`${ghost} mt-2`} onClick={() => save({ ...brain, savedReplies: brain.savedReplies.filter((x) => x.id !== s.id) })}>Delete</button></li>)}</ul>
      <div className="mt-4 grid gap-2"><input className={input} placeholder="Trigger phrase" value={t} onChange={(e) => setT(e.target.value)} /><textarea className={input} placeholder="Answer" value={ta} onChange={(e) => setTa(e.target.value)} /><button className={btn} onClick={() => { if (t && ta) { save({ ...brain, savedReplies: [...brain.savedReplies, { id: `s${Date.now()}`, trigger: t, answer: ta }] }); setT(""); setTa(""); } }}>Add saved reply</button></div></section>
  </div>;
}

export function DeliveryPage() {
  const { brain, save } = useBrain();
  const [code, setCode] = useState(""); const [cap, setCap] = useState("");
  return <div className="mt-6 grid gap-4 lg:grid-cols-2">
    <section className={card}><h2 className="text-xl font-bold">Delivery rules</h2><Note>Totals computed in code. No zone = agent asks, never guesses.</Note>
      <ul className="mt-4 space-y-3">{brain.delivery.map((d) => <li key={d.id} className="rounded-2xl bg-paper p-3 text-sm"><b>{d.zone}</b><p>Charge {bdt(d.chargeBdt)}{d.freeAboveBdt ? ` · free above ${bdt(d.freeAboveBdt)}` : ""}</p>
      <div className="mt-2 flex gap-2"><button className={ghost} onClick={() => save({ ...brain, delivery: brain.delivery.map((x) => x.id === d.id ? { ...x, chargeBdt: Math.max(0, x.chargeBdt - 10) } : x) })}>Charge −10</button><button className={ghost} onClick={() => save({ ...brain, delivery: brain.delivery.map((x) => x.id === d.id ? { ...x, chargeBdt: x.chargeBdt + 10 } : x) })}>Charge +10</button></div></li>)}</ul></section>
    <section className={card}><h2 className="text-xl font-bold">Offers + discount cap</h2><Note>Cap enforced in code, not prompt only. Asking ৳500 off still gives max cap.</Note>
      <ul className="mt-4 space-y-3">{brain.offers.map((o) => <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3 text-sm"><span><b>{o.code}</b> · max {bdt(o.maxDiscountBdt)} · {o.active ? "active" : "off"}</span><button className={ghost} onClick={() => save({ ...brain, offers: brain.offers.map((x) => x.id === o.id ? { ...x, active: !x.active } : x) })}>{o.active ? "Turn off" : "Turn on"}</button></li>)}</ul>
      <div className="mt-4 grid gap-2 sm:grid-cols-3"><input className={input} placeholder="Code" value={code} onChange={(e) => setCode(e.target.value)} /><input className={input} placeholder="Max discount BDT" inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} /><button className={btn} onClick={() => { if (code && cap) { save({ ...brain, offers: [...brain.offers, { id: `o${Date.now()}`, code: code.toUpperCase(), maxDiscountBdt: Number(cap), active: true }] }); setCode(""); setCap(""); } }}>Add offer</button></div></section>
  </div>;
}

type Version = { v: number; text: string; status: "draft" | "published" | "archived" };
export function AgentDeskPage() {
  const { brain } = useBrain();
  const [versions, setVersions] = useState<Version[]>([{ v: 1, text: "Answer only from catalog/knowledge. Disclose AI. Never invent price, discount or stock. Handover when unsure.", status: "published" }]);
  const [draft, setDraft] = useState(versions[0].text);
  const [indexed, setIndexed] = useState<string>("Not indexed yet (mock)");
  const [chat, setChat] = useState<{ role: string; text: string; meta?: string }[]>([{ role: "cbot", text: "Test chat (mock AI). Try: earbuds dam koto? / T-shirt L size ache? / iPhone price? / delivery time", meta: "AI disclosed · demo" }]);
  const [msg, setMsg] = useState("");
  const health = answerHealth(brain);
  const send = (text: string) => { if (!text.trim()) return; const r = answer(text, brain); setChat((c) => [...c, { role: "customer", text }, { role: "cbot", text: r.text, meta: `${r.source} · ${r.lang} · mock credit ${r.mockCredit} · facts: ${r.facts.join(", ")}` }]); setMsg(""); };
  const publish = () => setVersions((vs) => [...vs.map((x) => ({ ...x, status: "archived" as const })), { v: vs.length + 1, text: draft, status: "published" }]);
  const rollback = (v: number) => { const target = versions.find((x) => x.v === v); if (!target) return; setDraft(target.text); setVersions((vs) => vs.map((x) => ({ ...x, status: x.v === v ? "published" : "archived" }))); };
  return <div className="mt-6 grid gap-4 xl:grid-cols-2">
    <section className={card}><h2 className="text-xl font-bold">Agent instructions</h2><Note>Draft → publish → rollback. Demo local state, no real model.</Note>
      <textarea className={`${input} mt-4 min-h-28`} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Instruction draft" />
      <div className="mt-3 flex flex-wrap gap-2"><button className={btn} onClick={publish}>Publish new version</button><button className={ghost} onClick={() => { const r = mockIndex(brain); setIndexed(`${r.status}: ${r.documents} documents`); }}>Run mock indexing</button></div>
      <p className="mt-3 text-sm text-muted">{indexed}</p>
      <ul className="mt-4 space-y-2 text-sm">{versions.map((v) => <li key={v.v} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3"><span className="min-w-0"><b>v{v.v}</b> · {v.status}<span className="block break-words text-muted">{v.text}</span></span>{v.status !== "published" && <button className={ghost} onClick={() => rollback(v.v)}>Rollback</button>}</li>)}</ul>
      <h3 className="mt-5 font-bold">Answer health</h3>
      <ul className="mt-2 space-y-1 text-sm">{health.map((h) => <li key={h.name}>{h.pass ? "Pass" : "FAIL"} · {h.name}</li>)}</ul></section>
    <section className={card}><h2 className="text-xl font-bold">Test chat</h2><Note>Deterministic mock AI grounded only in catalog / knowledge / delivery / offers. Saved replies first, free.</Note>
      <div className="mt-4 space-y-3">{chat.map((m, i) => <div key={i} className={`max-w-[92%] rounded-2xl p-3 text-sm ${m.role === "customer" ? "ml-auto bg-moss text-white" : "bg-paper"}`}><p className="break-words">{m.text}</p>{m.meta && <p className="mt-1 text-xs opacity-70">{m.meta}</p>}</div>)}</div>
      <div className="mt-4 flex flex-wrap gap-2">{["earbuds dam koto?", "টি-শার্ট L size আছে?", "iPhone price koto?", "earbuds 500 taka discount total dhaka", "delivery time koto?", "warranty ache?"].map((s) => <button key={s} className={ghost} onClick={() => send(s)}>{s}</button>)}</div>
      <div className="mt-3 flex gap-2"><input className={input} placeholder="Type Bangla / Banglish / English" value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send(msg)} /><button className={btn} onClick={() => send(msg)}>Send</button></div></section>
  </div>;
}
