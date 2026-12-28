"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { bdt, seedBrain } from "@/lib/catalog";
import {
  AI_DISCLOSURE, WIDGET_DAILY_LIMIT, addToCart, calendarByDay, cartTotals, checkoutCod,
  createSocialPost, dhakaDayKey, seedSocialPosts, shopSummary, widgetEmbedSnippet,
  type CartItem, type SocialPlatform, type SocialPost, type WidgetMessage,
} from "@/lib/surfaces";

const card = "min-w-0 rounded-3xl border border-line bg-card p-5";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const btn = "rounded-full bg-moss px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const ghost = "rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-semibold";
const Note = ({ children }: { children: React.ReactNode }) =>
  <p className="mt-4 rounded-2xl bg-paper p-3 text-sm text-muted">{children}</p>;

function visitorId() {
  try {
    let v = localStorage.getItem("cbot-visitor-id");
    if (!v) { v = `visitor-${Math.random().toString(36).slice(2, 10)}`; localStorage.setItem("cbot-visitor-id", v); }
    return v;
  } catch { return "visitor-demo"; }
}

export function WidgetChat() {
  const [messages, setMessages] = useState<WidgetMessage[]>([]);
  const [text, setText] = useState("");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [voiceNote, setVoiceNote] = useState("");
  const cursor = useRef(0);
  const vid = useRef("");

  const poll = useCallback(async () => {
    if (!vid.current) return;
    try {
      const r = await fetch(`/api/widget/chat?visitorId=${encodeURIComponent(vid.current)}&after=${cursor.current}`);
      const data = await r.json();
      if (data.messages?.length) {
        cursor.current = data.cursor;
        setMessages((m) => [...m, ...data.messages.filter((x: WidgetMessage) => !m.some((y) => y.seq === x.seq))]);
      }
      if (data.voice) setVoiceNote(data.voice.note);
    } catch { /* polling retries */ }
  }, []);

  useEffect(() => {
    vid.current = visitorId();
    poll();
    const t = setInterval(poll, 4000); // cursor polling, no websocket needed
    return () => clearInterval(t);
  }, [poll]);

  const send = async () => {
    if (!text.trim()) return;
    setError("");
    const r = await fetch("/api/widget/chat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitorId: vid.current, text }),
    });
    const data = await r.json();
    if (!r.ok) { setError(data.error ?? "Could not send."); if (data.remaining !== undefined) setRemaining(data.remaining); return; }
    setText(""); setRemaining(data.remaining);
    cursor.current = data.cursor;
    setMessages(data.messages);
  };

  return <div className="mx-auto flex min-h-screen w-full max-w-xl flex-col p-4">
    <header className="rounded-3xl border border-line bg-card p-4">
      <p className="text-xl font-black">Demo Gadget House <span className="text-signal">· cbot</span></p>
      <p className="mt-1 text-sm text-muted">{AI_DISCLOSURE}</p>
      <p className="mt-1 text-xs text-muted">Website chat demo · limit {WIDGET_DAILY_LIMIT} messages/visitor/day{remaining !== null ? ` · ${remaining} left today` : ""} · replies grounded in demo catalog</p>
    </header>
    <div className="mt-3 flex-1 space-y-2 overflow-y-auto rounded-3xl border border-line bg-card p-4" aria-live="polite">
      {messages.length === 0 && <p className="text-sm text-muted">Ask about a product — e.g. “earbuds dam koto?” or “delivery time”. Type “human” for handover.</p>}
      {messages.map((m) => <div key={m.seq} className={m.from === "visitor" ? "flex justify-end" : "flex justify-start"}>
        <p className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${m.from === "visitor" ? "bg-moss text-white" : "bg-paper"}`}>{m.text}</p>
      </div>)}
    </div>
    {error && <p className="mt-2 rounded-2xl bg-card p-3 text-sm">{error}</p>}
    <div className="mt-3 flex gap-2">
      <input className={input} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && send()} placeholder="Message… (Bangla / Banglish / English)" aria-label="Chat message" />
      <button className={ghost} disabled title={voiceNote || "Voice needs STT provider key"}>🎙 Voice</button>
      <button className={btn} onClick={send}>Send</button>
    </div>
    <p className="mt-2 text-xs text-muted">Voice button gated: {voiceNote || "STT provider not connected — no fake transcript."}</p>
  </div>;
}

export function ShopPage() {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [zone, setZone] = useState("Dhaka");
  const [discount, setDiscount] = useState(0);
  const [customer, setCustomer] = useState({ name: "", phone: "", address: "" });
  const [msg, setMsg] = useState("");
  const totals = cartTotals(cart, seedBrain, zone, discount);

  return <div className="mx-auto w-full max-w-5xl p-4 sm:p-8">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-sm font-semibold text-muted">Shop website · demo</p>
        <h1 className="text-3xl font-black">Demo Gadget House</h1>
        <p className="mt-1 text-sm text-muted">Sample catalog, prices from the same catalog the AI uses. Cash on Delivery only — online payment not connected.</p>
      </div>
      <a className={ghost} href="/widget">Chat with AI assistant</a>
    </header>
    <section className="mt-6 grid gap-4 sm:grid-cols-2">
      {seedBrain.products.map((p) => <article key={p.id} className={card}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-paper text-lg font-black">{p.photoLabel}</div>
          <span className="rounded-full bg-paper px-2 py-1 text-xs font-semibold">{p.stock > 0 ? `Stock ${p.stock}` : "Out of stock"}</span>
        </div>
        <h2 className="mt-3 font-bold">{p.name}</h2>
        <p className="text-sm text-muted">{p.category} · {p.sku}{p.variants.length ? ` · ${p.variants.map((v) => `${v.label}: ${v.stock}`).join(", ")}` : ""}</p>
        <div className="mt-3 flex items-center justify-between">
          <b>{bdt(p.priceBdt)}</b>
          <button className={btn} disabled={p.stock <= 0} onClick={() => {
            const r = addToCart(cart, p.id, 1, seedBrain); setCart(r.cart); setMsg(r.error ?? `${p.name} added to cart (demo).`);
          }}>Add to cart</button>
        </div>
      </article>)}
    </section>
    <section className={`${card} mt-4`}>
      <h2 className="text-xl font-bold">Cart + COD checkout (demo)</h2>
      {totals.lines.length === 0 ? <p className="mt-2 text-sm text-muted">Cart is empty.</p> :
        <ul className="mt-2 space-y-1 text-sm">{totals.lines.map((l) => <li key={l.product.id} className="flex justify-between gap-2">
          <span>{l.product.name} × {l.qty}</span><b>{bdt(l.lineTotal)}</b></li>)}</ul>}
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <select className={input} value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Delivery zone">
          <option>Dhaka</option><option>Outside Dhaka</option>
        </select>
        <input className={input} type="number" min={0} value={discount} aria-label="Requested discount"
          onChange={(e) => setDiscount(Number(e.target.value) || 0)} placeholder="Discount ask (৳)" />
        <p className="rounded-xl bg-paper px-3 py-2 text-sm">{shopSummary(totals)}<span className="block text-xs text-muted">Discount cap {bdt(totals.discountCap)} enforced in code.</span></p>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <input className={input} placeholder="Your name" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
        <input className={input} placeholder="Mobile 01XXXXXXXXX" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} />
        <input className={input} placeholder="Delivery address" value={customer.address} onChange={(e) => setCustomer({ ...customer, address: e.target.value })} />
      </div>
      <button className={`${btn} mt-3`} onClick={() => {
        const r = checkoutCod(cart, seedBrain, { ...customer, zone });
        setMsg(r.error ?? `Order ${r.order!.id} placed as demo — ${bdt(r.order!.totalBdt)}, ${r.order!.payment}. Status: ${r.order!.status}. A human confirms before dispatch; nothing was charged.`);
        if (r.order) setCart([]);
      }}>Place COD order (demo)</button>
      {msg && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm">{msg}</p>}
    </section>
  </div>;
}

export function WebsitePage() {
  const [origin, setOrigin] = useState("https://your-domain.example");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  return <div className="mt-6 min-w-0 space-y-4">
    <Note>Phase 7 surfaces, demo-labelled. Website widget answers from the catalog with <b>AI disclosure</b>, {WIDGET_DAILY_LIMIT} messages/visitor/day, cursor polling. Shop is COD demo; online payment stays gated (Phase 5).</Note>
    <section className={card}>
      <h2 className="text-xl font-bold">Website chat widget</h2>
      <p className="mt-1 text-sm text-muted">Paste this embed script on the shop website. It opens <code>/widget</code> in a panel; voice button stays disabled until an STT provider key is set.</p>
      <pre className="mt-3 overflow-x-auto rounded-2xl bg-paper p-3 text-xs">{widgetEmbedSnippet(origin)}</pre>
      <div className="mt-3 flex flex-wrap gap-2">
        <a className={btn} href="/widget">Open widget demo</a>
        <a className={ghost} href="/shop">Open shop demo</a>
        <a className={ghost} href="/api/surfaces/health">Surfaces health (JSON)</a>
      </div>
    </section>
    <section className={card}>
      <h2 className="text-xl font-bold">Channels in Phase 7 (gated)</h2>
      <ul className="mt-2 space-y-2 text-sm">
        <li className="rounded-xl bg-paper px-3 py-2"><b>Instagram:</b> DM adapter via Meta Graph — needs IG_ACCESS_TOKEN + IG_USER_ID, app review. Not connected.</li>
        <li className="rounded-xl bg-paper px-3 py-2"><b>WhatsApp:</b> official Business API only (no linked-device/QR). Webhook <code>/api/whatsapp/webhook</code>, free-form text inside 24h window, approved template outside. Needs WHATSAPP_ACCESS_TOKEN + phone number ID. Not connected.</li>
        <li className="rounded-xl bg-paper px-3 py-2"><b>TikTok:</b> comment reply adapter — needs TIKTOK_ACCESS_TOKEN. Not connected.</li>
      </ul>
    </section>
  </div>;
}

export function SocialPage() {
  const [posts, setPosts] = useState<SocialPost[]>(() => seedSocialPosts());
  const [mounted, setMounted] = useState(false);
  const [text, setText] = useState("");
  const [platforms, setPlatforms] = useState<SocialPlatform[]>(["facebook", "instagram"]);
  const [when, setWhen] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    try { const raw = localStorage.getItem("cbot-social-v1"); if (raw) setPosts(JSON.parse(raw)); } catch {}
    setMounted(true);
  }, []);
  const save = (p: SocialPost[]) => { setPosts(p); try { localStorage.setItem("cbot-social-v1", JSON.stringify(p)); } catch {} };
  if (!mounted) return <Note>Loading social scheduler…</Note>;
  const calendar = calendarByDay(posts);
  const toggle = (p: SocialPlatform) => setPlatforms((cur) => cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]);

  return <div className="mt-6 min-w-0 space-y-4">
    <Note>Social scheduler code ready, publishing <b>gated</b>: Facebook / Instagram / TikTok publish returns <b>not_configured</b> until the owner connects accounts. Due posts become “blocked — not connected”, never fake-published.</Note>
    {msg && <p className="rounded-2xl bg-card p-3 text-sm">{msg}</p>}
    <section className={card}>
      <h2 className="text-xl font-bold">Compose + schedule</h2>
      <textarea className={`${input} mt-3`} rows={3} value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Post text (Bangla / English)…" aria-label="Post text" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {(["facebook", "instagram", "tiktok"] as SocialPlatform[]).map((p) =>
          <button key={p} className={platforms.includes(p) ? btn : ghost} onClick={() => toggle(p)}>{p}</button>)}
        <input className="rounded-xl border border-line bg-paper px-3 py-2 text-sm" type="datetime-local" value={when}
          onChange={(e) => setWhen(e.target.value)} aria-label="Scheduled time" />
        <button className={btn} onClick={() => {
          const at = when ? new Date(when).getTime() : Date.now() + 3600_000;
          const r = createSocialPost(text, platforms, at);
          if (r.error) { setMsg(r.error); return; }
          save([r.post!, ...posts]); setText(""); setMsg(`Scheduled for ${new Date(at).toLocaleString()} (demo). Publishing stays gated until accounts are connected.`);
        }}>Schedule post</button>
        <button className={ghost} onClick={async () => {
          const r = await fetch("/api/surfaces/health").then((x) => x.json()).catch(() => null);
          setMsg(r ? `Publish check: Instagram ${r.instagram.status}, WhatsApp ${r.whatsapp.status}, TikTok ${r.tiktok.status}. Due posts are blocked, not fake-published.` : "Health check failed.");
          save(posts.map((p) => p.status === "scheduled" && p.scheduledAt <= Date.now()
            ? { ...p, status: "blocked-not-connected" as const, results: p.platforms.map((platform) => ({ platform, status: "not_configured" })) } : p));
        }}>Run due check</button>
      </div>
    </section>
    <section className={card}>
      <h2 className="text-xl font-bold">Calendar (Asia/Dhaka)</h2>
      {Object.entries(calendar).map(([day, dayPosts]) => <div key={day} className="mt-3">
        <p className="text-sm font-bold text-muted">{day}{day === dhakaDayKey(Date.now()) ? " · today" : ""}</p>
        <ul className="mt-1 space-y-2 text-sm">{dayPosts.map((p) => <li key={p.id} className="rounded-xl bg-paper px-3 py-2">
          <span className="flex flex-wrap justify-between gap-2"><span className="min-w-0 break-words">{p.text}</span>
          <b className="shrink-0">{p.status}</b></span>
          <span className="mt-1 block text-muted">{p.platforms.join(", ")} · {new Date(p.scheduledAt).toLocaleString()}
          {p.results.length ? ` · ${p.results.map((r) => `${r.platform}: ${r.status}`).join("; ")}` : ""}</span>
        </li>)}</ul>
      </div>)}
    </section>
  </div>;
}
