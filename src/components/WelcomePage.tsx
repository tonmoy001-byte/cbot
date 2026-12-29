"use client";
import { useEffect, useMemo, useState } from "react";
import { seedBrain, type Brain } from "@/lib/catalog";
import { isHttpsUrl, normalizeWelcome, resolveWelcome, seedWelcome, type SequenceStep, type StepKind, type WelcomeConfig } from "@/lib/sequence";

const card = "min-w-0 rounded-3xl border border-line bg-card p-5";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const btn = "rounded-full bg-moss px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const ghost = "rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-semibold";
const KINDS: [StepKind, string][] = [["text", "Text"], ["audio", "Voice note"], ["image", "Image"], ["video", "Video"],
  ["product-cards", "Product cards"], ["category-buttons", "Category buttons"]];

export function WelcomePage() {
  const [config, setConfig] = useState<WelcomeConfig>(seedWelcome);
  const [mounted, setMounted] = useState(false);
  const [saved, setSaved] = useState("");
  const [origin, setOrigin] = useState("");
  const [brain, setBrain] = useState<Brain>(seedBrain);
  useEffect(() => {
    try { const raw = localStorage.getItem("cbot-welcome-v1"); if (raw) setConfig(normalizeWelcome(JSON.parse(raw))); } catch {}
    setOrigin(window.location.origin);
    fetch("/api/orders?brain=1").then((r) => r.json()).then((d) => { if (d.brain) setBrain(d.brain); }).catch(() => {});
    setMounted(true);
  }, []);
  const save = (c: WelcomeConfig) => {
    const clean = normalizeWelcome(c); setConfig(clean);
    try {
      localStorage.setItem("cbot-welcome-v1", JSON.stringify(clean));
      const raw = localStorage.getItem("cbot-engine-v1");
      if (raw) { const engine = JSON.parse(raw); engine.welcome = clean; localStorage.setItem("cbot-engine-v1", JSON.stringify(engine)); }
    } catch {}
    setSaved("Saved in this browser (demo). Server/Messenger uses seed config until DB turn-on.");
  };
  const patch = (i: number, p: Partial<SequenceStep>) =>
    save({ ...config, steps: config.steps.map((s, j) => j === i ? { ...s, ...p } : s) });
  const move = (i: number, d: number) => {
    const steps = [...config.steps]; const j = i + d;
    if (j < 0 || j >= steps.length) return;
    [steps[i], steps[j]] = [steps[j], steps[i]]; save({ ...config, steps });
  };
  const preview = useMemo(() => resolveWelcome(config, brain, origin || undefined), [config, brain, origin]);
  if (!mounted) return <p className="mt-6 rounded-2xl bg-paper p-3 text-sm text-muted">Loading welcome editor…</p>;
  return <div className="mt-6 grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-xl font-bold">Welcome sequence — free, first message only</h2>
          <p className="mt-1 text-sm text-muted">New customer prothom message dile ekbar jay, credit 0. Voice/image/video step e public https URL na dile text fallback jay — fake media na.</p></div>
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={config.enabled} onChange={(e) => save({ ...config, enabled: e.target.checked })} /> On</label>
      </div>
      <ol className="mt-4 space-y-3">{config.steps.map((s, i) => <li key={s.id} className="rounded-2xl bg-paper p-3">
        <div className="flex flex-wrap items-center gap-2">
          <b className="text-sm">{i + 1}. {s.title}</b>
          <select className="rounded-lg border border-line bg-card px-2 py-1 text-sm" value={s.kind} aria-label="Step kind"
            onChange={(e) => patch(i, { kind: e.target.value as StepKind })}>
            {KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={s.enabled}
            onChange={(e) => patch(i, { enabled: e.target.checked })} /> on</label>
          <label className="flex items-center gap-1 text-sm text-muted">delay
            <input className="w-20 rounded-lg border border-line bg-card px-2 py-1 text-sm" type="number" min={0} max={5000} step={100}
              value={s.delayMs} aria-label="Step delay ms" onChange={(e) => patch(i, { delayMs: Number(e.target.value) || 0 })} /> ms</label>
          <span className="ml-auto flex gap-1">
            <button className={ghost} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
            <button className={ghost} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
            <button className={ghost} onClick={() => save({ ...config, steps: config.steps.filter((_, j) => j !== i) })}>Delete</button>
          </span>
        </div>
        <input className={`${input} mt-2`} value={s.title} aria-label="Step title" onChange={(e) => patch(i, { title: e.target.value })} />
        <textarea className={`${input} mt-2`} rows={2} value={s.body} aria-label="Step text"
          placeholder={s.kind === "text" ? "Message text (short Bangla)" : "Caption / fallback text"}
          onChange={(e) => patch(i, { body: e.target.value })} />
        {(s.kind === "image" || s.kind === "video" || s.kind === "audio") && <>
          <input className={`${input} mt-2`} value={s.url ?? ""} placeholder={`Public https ${s.kind} URL (owner supplied)`}
            onChange={(e) => patch(i, { url: e.target.value })} />
          <p className="mt-1 text-xs text-muted">{isHttpsUrl(s.url) ? "URL ok — media step send hobe." : "Valid https URL nai — ekhon text fallback jabe, media fake hobe na."}</p>
        </>}
        {s.kind === "product-cards" && <div className="mt-2 flex flex-wrap gap-2">
          {brain.products.map((p) => {
            const on = (s.productIds ?? []).includes(p.id);
            return <button key={p.id} className={on ? btn : ghost} aria-pressed={on} onClick={() =>
              patch(i, { productIds: on ? (s.productIds ?? []).filter((x) => x !== p.id) : [...(s.productIds ?? []), p.id] })}>
              {p.name}</button>;
          })}</div>}
      </li>)}</ol>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className={btn} onClick={() => save({ ...config, steps: [...config.steps,
          { id: `w${Date.now()}`, kind: "text", title: "New step", body: "", enabled: true, delayMs: 400 }] })}>Add step</button>
        <button className={ghost} onClick={() => save(seedWelcome)}>Reset demo sequence</button>
        <a className={ghost} href="/dashboard/inbox">Test in inbox simulator</a>
      </div>
      {saved && <p className="mt-3 text-sm text-muted" role="status">{saved}</p>}
    </section>
    <section className={card} aria-label="Welcome preview">
      <h2 className="text-xl font-bold">Customer preview</h2>
      <p className="mt-1 text-sm text-muted">First message → ei order e jay{origin ? ` · origin ${origin}` : ""}. Card button tap simulator e test kora jay.</p>
      <div className="mt-4 space-y-3 rounded-3xl bg-paper p-3">
        {!config.enabled && <p className="text-sm text-muted">Welcome off — normal reply jabe.</p>}
        {preview.map((o, i) => o.kind === "cards"
          ? <div key={i} className="flex gap-2 overflow-x-auto pb-1">{o.cards.map((c) =>
              <article key={c.title} className="w-52 shrink-0 rounded-2xl border border-line bg-card p-3">
                <div className="flex h-20 items-center justify-center rounded-xl bg-paper text-sm font-black">{c.imageUrl ? "Photo" : "No photo yet"}</div>
                <h3 className="mt-2 text-sm font-bold">{c.title}</h3><p className="text-xs text-muted">{c.subtitle}</p>
                <div className="mt-2 space-y-1">{c.buttons.map((b) =>
                  <span key={b.title} className="block rounded-full bg-moss px-3 py-1.5 text-center text-xs font-bold text-white">{b.title}</span>)}</div>
              </article>)}</div>
          : o.kind === "quick-replies"
            ? <div key={i}><p className="max-w-[90%] rounded-2xl bg-card p-3 text-sm">{o.text}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">{o.replies.map((r) =>
                  <span key={r.payload} className="rounded-full border border-moss px-3 py-1 text-xs font-bold">{r.title}</span>)}</div></div>
            : o.kind === "media"
              ? <p key={i} className="max-w-[90%] rounded-2xl bg-card p-3 text-sm"><b>{o.media}</b> · {o.caption ?? o.url}</p>
              : <p key={i} className="max-w-[90%] rounded-2xl bg-card p-3 text-sm">{o.text}{o.delayMs ? <span className="block text-xs text-muted">delay {o.delayMs}ms</span> : null}</p>)}
      </div>
    </section>
  </div>;
}
