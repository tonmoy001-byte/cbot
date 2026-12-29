"use client";
import { useEffect, useState } from "react";
import {
  addKnowledgeText, addSavedReply, answer, answerHealth, askKnowledge, bdt, indexBrain, productSlug,
  resolveUnknownToKnowledge, rewriteSavedReply, seedBrain, upsertProduct,
  type Brain, type Product,
} from "@/lib/catalog";
import { savedCandidates } from "@/lib/gaps";

/** Single brain: load shared server brain, save edits back (POST) + localStorage fallback. */
function useBrain() {
  const [brain, setBrain] = useState<Brain>(seedBrain);
  useEffect(() => {
    // Local full brain first; public server snapshot only fills catalog
    // fields and must never wipe knowledge/saved replies/instructions.
    try { const raw = localStorage.getItem("cbot-brain-v1"); if (raw) { setBrain(JSON.parse(raw)); return; } } catch {}
    fetch("/api/orders?brain=1").then((r) => r.json()).then((d) => {
      if (d.brain) setBrain((prev) => ({ ...prev, products: d.brain.products, categories: d.brain.categories, delivery: d.brain.delivery, shop: d.brain.shop }));
    }).catch(() => {});
  }, []);
  const save = (b: Brain) => {
    setBrain(b);
    try { localStorage.setItem("cbot-brain-v1", JSON.stringify(b)); } catch {}
    fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "brain", brain: b }) }).catch(() => {});
  };
  return { brain, save };
}
const card = "rounded-3xl border border-line bg-card p-5";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const btn = "rounded-full bg-moss px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const ghost = "rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-semibold";
function Note({ children }: { children: React.ReactNode }) { return <p className="mt-4 rounded-2xl bg-paper p-3 text-sm text-muted">{children}</p>; }

export function ProductsPage() {
  const { brain, save } = useBrain();
  const [form, setForm] = useState({ name: "", price: "", category: "Audio", stock: "0", sku: "", imageUrl: "", description: "", aliases: "", variants: "", slug: "", status: "live" as "live" | "draft", compareAt: "" });
  const [cat, setCat] = useState(""); const [msg, setMsg] = useState("");
  const [edit, setEdit] = useState<Record<string, { name: string; price: string }>>({});
  const add = () => {
    const r = upsertProduct(brain, { name: form.name, priceBdt: Number(form.price), category: form.category,
      stock: Number(form.stock), sku: form.sku || `DEMO-${brain.products.length + 1}`, imageUrl: form.imageUrl || undefined,
      description: form.description || undefined, slug: form.slug || undefined, status: form.status,
      compareAtBdt: form.compareAt ? Number(form.compareAt) : undefined,
      aliases: form.aliases.split(",").map((a) => a.trim()).filter(Boolean),
      variants: form.variants.split(",").map((v) => v.trim()).filter(Boolean).map((v) => { const [label, stock] = v.split(":"); return { label: label.trim(), stock: Number(stock) || 0 }; }) });
    if (r.error) { setMsg(r.error); return; }
    save(r.brain); setMsg(`Added ${r.product!.name} (${r.product!.status}, /landing/${productSlug(r.product!)})`);
    setForm({ name: "", price: "", category: "Audio", stock: "0", sku: "", imageUrl: "", description: "", aliases: "", variants: "", slug: "", status: "live", compareAt: "" });
  };
  const patch = (id: string, fn: (p: Product) => Product) => save({ ...brain, products: brain.products.map((p) => p.id === id ? fn(p) : p) });
  const saveEdit = (p: Product) => {
    const e = edit[p.id]; if (!e) return;
    const r = upsertProduct(brain, { ...p, name: e.name, priceBdt: Number(e.price) });
    if (r.error) { setMsg(r.error); return; }
    save(r.brain); setMsg(`Saved ${r.product!.name} — ${bdt(r.product!.priceBdt)}`);
  };
  return <div className="mt-6 space-y-4">
    <Note>Edits save to the shared server brain (demo in-memory until DB) — shop, widget, landing and orders read the same copy. Photo = public https URL, else labelled placeholder.</Note>
    {msg && <p className="rounded-2xl bg-card p-3 text-sm" role="status">{msg}</p>}
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{brain.products.map((p) => <article key={p.id} className={card}>
      <div className="flex gap-3">
        {p.imageUrl?.startsWith("https://")
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={p.imageUrl} alt={p.name} className="h-16 w-16 shrink-0 rounded-2xl object-cover" />
          : <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-moss text-xl font-black text-white" aria-label="Photo placeholder">{p.photoLabel}</div>}
        <div className="min-w-0"><h2 className="break-words font-bold">{p.name}</h2>
          <p className="text-sm text-muted">{p.sku} · {p.category} · {p.status ?? "live"} · /landing/{productSlug(p)}</p>
          <p className="mt-1 text-xl font-black">{bdt(p.priceBdt)}{p.compareAtBdt ? <span className="text-sm text-muted"> <s>{bdt(p.compareAtBdt)}</s></span> : null}</p></div></div>
      {p.description && <p className="mt-2 text-sm text-muted">{p.description}</p>}
      <p className="mt-3 text-sm">Stock: <b>{p.stock}</b> {p.stock === 0 && <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-bold text-signal">stock out</span>}</p>
      {p.variants.length > 0 && <ul className="mt-2 space-y-1 text-sm">{p.variants.map((v) => <li key={v.label} className="flex items-center justify-between gap-2"><span>{v.label}: {v.stock}</span><span className="flex gap-1"><button className={ghost} onClick={() => patch(p.id, (x) => ({ ...x, variants: x.variants.map((y) => y.label === v.label ? { ...y, stock: Math.max(0, y.stock - 1) } : y), stock: Math.max(0, x.stock - 1) }))}>−</button><button className={ghost} onClick={() => patch(p.id, (x) => ({ ...x, variants: x.variants.map((y) => y.label === v.label ? { ...y, stock: y.stock + 1 } : y), stock: x.stock + 1 }))}>+</button></span></li>)}</ul>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <input className={input} aria-label="Edit name" value={edit[p.id]?.name ?? p.name} onChange={(e) => setEdit({ ...edit, [p.id]: { name: e.target.value, price: edit[p.id]?.price ?? String(p.priceBdt) } })} />
        <input className={input} aria-label="Edit price BDT" inputMode="numeric" value={edit[p.id]?.price ?? String(p.priceBdt)} onChange={(e) => setEdit({ ...edit, [p.id]: { name: edit[p.id]?.name ?? p.name, price: e.target.value } })} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={ghost} onClick={() => saveEdit(p)}>Save name/price</button>
        <button className={ghost} onClick={() => patch(p.id, (x) => ({ ...x, status: x.status === "draft" ? "live" : "draft" }))}>{p.status === "draft" ? "Publish (live)" : "Move to draft"}</button>
        <button className={ghost} onClick={() => patch(p.id, (x) => ({ ...x, stock: Math.max(0, x.stock - 1) }))}>Stock −</button>
        <button className={ghost} onClick={() => patch(p.id, (x) => ({ ...x, stock: x.stock + 1 }))}>Stock +</button>
        <button className={ghost} onClick={() => save({ ...brain, products: brain.products.filter((x) => x.id !== p.id) })}>Delete</button>
      </div>
    </article>)}</section>
    <section className={`${card} grid gap-3 sm:grid-cols-2 lg:grid-cols-3`}>
      <h2 className="font-bold sm:col-span-2 lg:col-span-3">Add product</h2>
      <input className={input} placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <input className={input} placeholder="Price BDT" inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
      <input className={input} placeholder="Compare-at BDT (optional)" inputMode="numeric" value={form.compareAt} onChange={(e) => setForm({ ...form, compareAt: e.target.value })} />
      <input className={input} placeholder="SKU" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
      <input className={input} placeholder="Slug (optional)" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
      <select className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{brain.categories.map((c) => <option key={c}>{c}</option>)}</select>
      <input className={input} placeholder="Stock" inputMode="numeric" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
      <select className={input} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as "live" | "draft" })}><option value="live">Live</option><option value="draft">Draft</option></select>
      <input className={input} placeholder="Photo https URL" value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} />
      <input className={input} placeholder="Aliases, comma separated" value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} />
      <input className={input} placeholder="Variants e.g. M:10, L:0" value={form.variants} onChange={(e) => setForm({ ...form, variants: e.target.value })} />
      <textarea className={`${input} sm:col-span-2`} placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      <button className={btn} onClick={add}>Add product</button>
      <div className="flex gap-2 sm:col-span-2"><input className={input} placeholder="New category" value={cat} onChange={(e) => setCat(e.target.value)} /><button className={ghost} onClick={() => { if (cat) { save({ ...brain, categories: [...brain.categories, cat] }); setCat(""); } }}>Add category</button></div>
      <p className="text-sm text-muted">Categories: {brain.categories.join(" · ")}</p>
    </section>
  </div>;
}

export function KnowledgePage() {
  const { brain, save } = useBrain();
  const [q, setQ] = useState(""); const [a, setA] = useState("");
  const [paste, setPaste] = useState(""); const [ask, setAsk] = useState(""); const [askResult, setAskResult] = useState("");
  const [msg, setMsg] = useState("");
  const [sr, setSr] = useState({ name: "", shortcut: "", trigger: "", answer: "", scope: "shared" as "shared" | "personal", triggerType: "keyword" as "keyword" | "exact", variables: "", messages: "" });
  const [srProducts, setSrProducts] = useState<string[]>([]);
  const [humanReplies, setHumanReplies] = useState("");
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [unknownDraft, setUnknownDraft] = useState<Record<string, string>>({});
  const candidates = savedCandidates(humanReplies.split("\n").filter(Boolean), 2).filter((c) => !dismissed.includes(c.text));
  const addSaved = (name: string, trigger: string, answerText: string) => {
    const vars = Object.fromEntries(sr.variables.split(",").map((v) => v.trim()).filter(Boolean).map((v) => { const [k, ...rest] = v.split("="); return [k.trim(), rest.join("=").trim()]; }));
    const r = addSavedReply(brain, { name, trigger, answer: answerText, shortcut: sr.shortcut || undefined, scope: sr.scope,
      triggerType: sr.triggerType, variables: vars, productIds: srProducts,
      messages: sr.messages.split("\n").map((m) => m.trim()).filter(Boolean) });
    if (r.error) { setMsg(r.error); return false; }
    save(r.brain); setMsg(`Saved reply added: ${r.reply!.name} (/${r.reply!.shortcut ?? "—"}, ${r.reply!.scope}, ${r.reply!.productIds?.length ?? 0} products)`); return true;
  };
  return <div className="mt-6 grid gap-4 lg:grid-cols-2">
    <div className="space-y-4">
      <section className={card}><h2 className="text-xl font-bold">Knowledge FAQ</h2><Note>Agent answers only from these entries + catalog. Search precedence: exact question, then keyword score, then pasted/uploaded chunk.</Note>
        <ul className="mt-4 space-y-3">{brain.knowledge.map((k) => <li key={k.id} className="rounded-2xl bg-paper p-3 text-sm"><b>{k.question}</b>
          <span className="text-muted"> · {k.source ?? "faq"}{k.sourceName ? ` (${k.sourceName})` : ""}</span><p className="mt-1">{k.answer}</p>
          <button className={`${ghost} mt-2`} onClick={() => save({ ...brain, knowledge: brain.knowledge.filter((x) => x.id !== k.id) })}>Delete</button></li>)}</ul>
        <div className="mt-4 grid gap-2"><input className={input} placeholder="Question" value={q} onChange={(e) => setQ(e.target.value)} />
          <textarea className={input} placeholder="Answer" value={a} onChange={(e) => setA(e.target.value)} />
          <button className={btn} onClick={() => { if (q && a) { save({ ...brain, knowledge: [...brain.knowledge, { id: `k${Date.now()}`, question: q, answer: a, keywords: q.toLowerCase().split(/\s+/).filter((w) => w.length > 2), source: "faq" }] }); setQ(""); setA(""); } }}>Add FAQ</button></div>
        <h3 className="mt-6 font-bold">Paste / upload knowledge (.txt, .md)</h3>
        <textarea className={`${input} mt-2`} rows={5} placeholder={"Policy heading\nPolicy text...\n\nNext heading\nMore text..."} value={paste} onChange={(e) => setPaste(e.target.value)} />
        <div className="mt-2 flex flex-wrap gap-2">
          <button className={btn} onClick={() => { const r = addKnowledgeText(brain, paste, "pasted text", "paste"); if (r.error) setMsg(r.error); else { save(r.brain); setPaste(""); setMsg(`Indexed ${r.added} chunk(s) from paste (mock index ledger updated).`); } }}>Add pasted text + index</button>
          <label className={ghost}>Upload .txt/.md<input type="file" accept=".txt,.md" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            const r = addKnowledgeText(brain, await f.text(), f.name, "upload");
            if (r.error) setMsg(r.error); else { save(r.brain); setMsg(`Indexed ${r.added} chunk(s) from ${f.name}.`); }
          }} /></label>
        </div>
        <h3 className="mt-6 font-bold">Ask knowledge</h3>
        <div className="mt-2 flex gap-2"><input className={input} placeholder="e.g. warranty ache?" value={ask} onChange={(e) => setAsk(e.target.value)} />
          <button className={btn} onClick={() => { const r = askKnowledge(brain, ask); setAskResult(`${r.found ? `(${r.source}) ` : ""}${r.answer}`); }}>Ask</button></div>
        {askResult && <p className="mt-2 rounded-2xl bg-paper p-3 text-sm">{askResult}</p>}
        <h3 className="mt-6 font-bold">Indexing ledger</h3>
        <button className={`${ghost} mt-2`} onClick={() => { const r = indexBrain(brain); save(r.brain); setMsg(`Mock indexed ${r.entry.documents} documents, ${r.entry.chunks} chunks.`); }}>Run mock indexing</button>
        <ul className="mt-2 space-y-1 text-sm">{(brain.indexLedger ?? []).slice(0, 8).map((l) =>
          <li key={l.id} className="rounded-xl bg-paper px-3 py-2">{new Date(l.at).toLocaleString()} · {l.source} · {l.documents} docs / {l.chunks} chunks · {l.status}</li>)}
          {(brain.indexLedger ?? []).length === 0 && <li className="text-muted">No indexing runs yet.</li>}</ul>
      </section>
      <section className={card}><h2 className="text-xl font-bold">Unknown questions</h2>
        <Note>Clarify replies record here. Teach a draft, resolve — it becomes knowledge.</Note>
        <ul className="mt-3 space-y-3">{(brain.unknowns ?? []).map((u) => <li key={u.key} className="rounded-2xl bg-paper p-3 text-sm">
          <b>{u.question}</b> <span className="text-muted">× {u.count} · {u.status}</span>
          {u.status !== "resolved" && <div className="mt-2 flex gap-2">
            <input className={input} placeholder="Teach answer" value={unknownDraft[u.key] ?? u.draftAnswer ?? ""} onChange={(e) => setUnknownDraft({ ...unknownDraft, [u.key]: e.target.value })} />
            <button className={btn} onClick={() => { const r = resolveUnknownToKnowledge(brain, u.key, unknownDraft[u.key]); if (r.error) setMsg(r.error); else { save(r.brain); setMsg("Resolved — added to knowledge."); } }}>Resolve to knowledge</button></div>}
        </li>)}{(brain.unknowns ?? []).length === 0 && <li className="text-sm text-muted">No unknown questions recorded yet.</li>}</ul>
      </section>
    </div>
    <div className="space-y-4">
      <section className={card}><h2 className="text-xl font-bold">Saved replies</h2>
        <Note>Matched before AI, free. Exact trigger beats keyword; conflicting keyword matches are suppressed. Limits: shared 300 / personal 100, max 5 messages, max 10 products.</Note>
        {msg && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm" role="status">{msg}</p>}
        <ul className="mt-4 space-y-3">{brain.savedReplies.map((s) => <li key={s.id} className="rounded-2xl bg-paper p-3 text-sm">
          <b>{s.name ?? s.trigger}</b> <span className="text-muted">/{s.shortcut ?? "—"} · {s.scope ?? "shared"} · {s.triggerType ?? "keyword"} · trigger: {s.trigger}</span>
          <p className="mt-1">{s.answer}</p>
          {(s.productIds?.length ?? 0) > 0 && <p className="text-muted">Products: {s.productIds!.map((id) => brain.products.find((p) => p.id === id)?.name ?? id).join(", ")}</p>}
          <div className="mt-2 flex gap-2">
            <button className={ghost} onClick={() => setMsg(rewriteSavedReply(s.answer).note)}>AI rewrite</button>
            <button className={ghost} onClick={() => save({ ...brain, savedReplies: brain.savedReplies.filter((x) => x.id !== s.id) })}>Delete</button>
          </div></li>)}</ul>
        <div className="mt-4 grid gap-2">
          <input className={input} placeholder="Name (required)" value={sr.name} onChange={(e) => setSr({ ...sr, name: e.target.value })} />
          <input className={input} placeholder="Shortcut e.g. delivery (no spaces)" value={sr.shortcut} onChange={(e) => setSr({ ...sr, shortcut: e.target.value })} />
          <input className={input} placeholder="Trigger phrase" value={sr.trigger} onChange={(e) => setSr({ ...sr, trigger: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <select className={input} value={sr.scope} onChange={(e) => setSr({ ...sr, scope: e.target.value as "shared" | "personal" })}><option value="shared">Shared</option><option value="personal">Personal</option></select>
            <select className={input} value={sr.triggerType} onChange={(e) => setSr({ ...sr, triggerType: e.target.value as "keyword" | "exact" })}><option value="keyword">Keyword trigger</option><option value="exact">Exact trigger</option></select>
          </div>
          <textarea className={input} placeholder="Answer — variables like {{name}}" value={sr.answer} onChange={(e) => setSr({ ...sr, answer: e.target.value })} />
          <input className={input} placeholder="Variable defaults e.g. name=Rahim, shop=Demo" value={sr.variables} onChange={(e) => setSr({ ...sr, variables: e.target.value })} />
          <textarea className={input} placeholder="Extra messages, one per line (max 4 more)" value={sr.messages} onChange={(e) => setSr({ ...sr, messages: e.target.value })} />
          <div className="flex flex-wrap gap-2">{brain.products.map((p) => {
            const on = srProducts.includes(p.id);
            return <button key={p.id} className={on ? btn : ghost} aria-pressed={on}
              onClick={() => setSrProducts(on ? srProducts.filter((x) => x !== p.id) : [...srProducts, p.id])}>{p.name}</button>;
          })}</div>
          <button className={btn} onClick={() => { if (addSaved(sr.name, sr.trigger, sr.answer)) { setSr({ name: "", shortcut: "", trigger: "", answer: "", scope: "shared", triggerType: "keyword", variables: "", messages: "" }); setSrProducts([]); } }}>Add saved reply</button>
        </div>
      </section>
      <section className={card}><h2 className="text-xl font-bold">Auto-build candidates</h2>
        <Note>Paste repeated human replies (one per line). Candidates need owner approval — nothing auto-publishes.</Note>
        <textarea className={`${input} mt-3`} rows={4} placeholder="Repeated human reply lines..." value={humanReplies} onChange={(e) => setHumanReplies(e.target.value)} />
        <ul className="mt-3 space-y-2">{candidates.map((c) => <li key={c.text} className="rounded-2xl bg-paper p-3 text-sm">
          <p>{c.text}</p><p className="text-muted">× {c.count} · {c.status}</p>
          <div className="mt-2 flex gap-2">
            <button className={btn} onClick={() => { if (addSaved(c.text.slice(0, 40), c.text.slice(0, 60), c.text)) setDismissed([...dismissed, c.text]); }}>Approve as saved reply</button>
            <button className={ghost} onClick={() => setDismissed([...dismissed, c.text])}>Reject</button>
          </div></li>)}{candidates.length === 0 && <li className="text-sm text-muted">No repeated replies yet (need 2+ same lines).</li>}</ul>
      </section>
    </div>
  </div>;
}

export function DeliveryPage() {
  const { brain, save } = useBrain();
  const [code, setCode] = useState(""); const [cap, setCap] = useState(""); const [allowed, setAllowed] = useState("");
  return <div className="mt-6 grid gap-4 lg:grid-cols-2">
    <section className={card}><h2 className="text-xl font-bold">Delivery rules</h2><Note>Totals computed in code. Zone unset = order arrives, delivery charge confirmed later — never guessed.</Note>
      <ul className="mt-4 space-y-3">{brain.delivery.map((d) => <li key={d.id} className="rounded-2xl bg-paper p-3 text-sm"><b>{d.zone}</b><p>Charge {bdt(d.chargeBdt)}{d.freeAboveBdt ? ` · free above ${bdt(d.freeAboveBdt)}` : ""} · ETA {d.eta}</p>
      <div className="mt-2 flex gap-2"><button className={ghost} onClick={() => save({ ...brain, delivery: brain.delivery.map((x) => x.id === d.id ? { ...x, chargeBdt: Math.max(0, x.chargeBdt - 10) } : x) })}>Charge −10</button><button className={ghost} onClick={() => save({ ...brain, delivery: brain.delivery.map((x) => x.id === d.id ? { ...x, chargeBdt: x.chargeBdt + 10 } : x) })}>Charge +10</button></div></li>)}</ul></section>
    <section className={card}><h2 className="text-xl font-bold">Offers + discount cap</h2><Note>Public discount needs a valid offer code, capped in code. Special offers: list allowed product codes (SKUs) — empty = all products.</Note>
      <ul className="mt-4 space-y-3">{brain.offers.map((o) => <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3 text-sm">
        <span><b>{o.code}</b> · max {bdt(o.maxDiscountBdt)} · {o.active ? "active" : "off"}{o.allowedCodes?.length ? ` · only ${o.allowedCodes.join(", ")}` : ""}</span>
        <button className={ghost} onClick={() => save({ ...brain, offers: brain.offers.map((x) => x.id === o.id ? { ...x, active: !x.active } : x) })}>{o.active ? "Turn off" : "Turn on"}</button></li>)}</ul>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <input className={input} placeholder="Code" value={code} onChange={(e) => setCode(e.target.value)} />
        <input className={input} placeholder="Max discount BDT" inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} />
        <input className={`${input} sm:col-span-2`} placeholder="Allowed product codes e.g. DEMO-001, DEMO-004 (optional)" value={allowed} onChange={(e) => setAllowed(e.target.value)} />
        <button className={btn} onClick={() => { if (code && cap) { save({ ...brain, offers: [...brain.offers, { id: `o${Date.now()}`, code: code.toUpperCase(), maxDiscountBdt: Number(cap), active: true, allowedCodes: allowed.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean) }] }); setCode(""); setCap(""); setAllowed(""); } }}>Add offer</button>
      </div></section>
  </div>;
}

type Version = { v: number; text: string; examples: string; status: "draft" | "published" | "archived" };
const parseExamples = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean)
  .map((l) => { const [customer, ...rest] = l.split("=>"); return { customer: customer.trim(), reply: rest.join("=>").trim() }; })
  .filter((e) => e.customer && e.reply);
export function AgentDeskPage() {
  const { brain, save } = useBrain();
  const [versions, setVersions] = useState<Version[]>([{ v: 1, text: brain.instructions ?? "Answer only from catalog/knowledge. Disclose AI. Never invent price, discount or stock. Handover when unsure.", examples: "", status: "published" }]);
  const [draft, setDraft] = useState(versions[0].text);
  const [examples, setExamples] = useState("");
  const [indexed, setIndexed] = useState<string>("Not indexed yet (mock)");
  const [chat, setChat] = useState<{ role: string; text: string; meta?: string }[]>([{ role: "cbot", text: "Test chat (mock AI). Try: earbuds dam koto? / T-shirt L size ache? / iPhone price? / delivery time", meta: "AI disclosed · demo" }]);
  const [msg, setMsg] = useState("");
  const health = answerHealth(brain);
  const send = (text: string) => { if (!text.trim()) return; const r = answer(text, brain); setChat((c) => [...c, { role: "customer", text }, { role: "cbot", text: r.text, meta: `${r.source} · ${r.lang} · mock credit ${r.mockCredit} · facts: ${r.facts.join(", ")}` }]); setMsg(""); };
  const publish = () => {
    // Published instruction + examples go into the shared brain, so replies change everywhere.
    save({ ...brain, instructions: draft, instructionExamples: parseExamples(examples) });
    setVersions((vs) => [...vs.map((x) => ({ ...x, status: "archived" as const })), { v: vs.length + 1, text: draft, examples, status: "published" }]);
  };
  const rollback = (v: number) => { const target = versions.find((x) => x.v === v); if (!target) return;
    setDraft(target.text); setExamples(target.examples);
    save({ ...brain, instructions: target.text, instructionExamples: parseExamples(target.examples) });
    setVersions((vs) => vs.map((x) => ({ ...x, status: x.v === v ? "published" : "archived" }))); };
  return <div className="mt-6 grid gap-4 xl:grid-cols-2">
    <section className={card}><h2 className="text-xl font-bold">Agent instructions</h2><Note>Draft → publish → rollback. Publishing writes instruction + examples into the shared brain — test chat and server surfaces reply with them. No real model.</Note>
      <textarea className={`${input} mt-4 min-h-28`} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Instruction draft" />
      <textarea className={`${input} mt-2 min-h-20`} value={examples} onChange={(e) => setExamples(e.target.value)}
        placeholder={"Examples, one per line: customer text => approved reply"} aria-label="Instruction examples" />
      <div className="mt-3 flex flex-wrap gap-2"><button className={btn} onClick={publish}>Publish new version</button>
        <button className={ghost} onClick={() => { const r = indexBrain(brain); save(r.brain); setIndexed(`${r.entry.status}: ${r.entry.documents} documents, ${r.entry.chunks} chunks`); }}>Run mock indexing</button></div>
      <p className="mt-3 text-sm text-muted">{indexed}</p>
      <ul className="mt-2 space-y-1 text-sm">{(brain.indexLedger ?? []).slice(0, 5).map((l) =>
        <li key={l.id} className="rounded-xl bg-paper px-3 py-2">{new Date(l.at).toLocaleString()} · {l.source} · {l.documents} docs</li>)}</ul>
      <ul className="mt-4 space-y-2 text-sm">{versions.map((v) => <li key={v.v} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3"><span className="min-w-0"><b>v{v.v}</b> · {v.status}<span className="block break-words text-muted">{v.text}</span>{v.examples && <span className="block break-words text-muted">{v.examples}</span>}</span>{v.status !== "published" && <button className={ghost} onClick={() => rollback(v.v)}>Rollback</button>}</li>)}</ul>
      <h3 className="mt-5 font-bold">Answer health</h3>
      <ul className="mt-2 space-y-1 text-sm">{health.map((h) => <li key={h.name}>{h.pass ? "Pass" : "FAIL"} · {h.name}</li>)}</ul></section>
    <section className={card}><h2 className="text-xl font-bold">Test chat</h2><Note>Deterministic mock AI grounded only in catalog / knowledge / delivery / offers. Saved replies first, free.</Note>
      <div className="mt-4 space-y-3">{chat.map((m, i) => <div key={i} className={`max-w-[92%] rounded-2xl p-3 text-sm ${m.role === "customer" ? "ml-auto bg-moss text-white" : "bg-paper"}`}><p className="break-words">{m.text}</p>{m.meta && <p className="mt-1 text-xs opacity-70">{m.meta}</p>}</div>)}</div>
      <div className="mt-4 flex flex-wrap gap-2">{["earbuds dam koto?", "টি-শার্ট L size আছে?", "iPhone price koto?", "earbuds 500 taka discount WELCOME total dhaka", "delivery time koto?", "warranty ache?"].map((s) => <button key={s} className={ghost} onClick={() => send(s)}>{s}</button>)}</div>
      <div className="mt-3 flex gap-2"><input className={input} placeholder="Type Bangla / Banglish / English" value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send(msg)} /><button className={btn} onClick={() => send(msg)}>Send</button></div></section>
  </div>;
}
