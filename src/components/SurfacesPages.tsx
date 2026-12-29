"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { bdt, productSlug, seedBrain, type Brain } from "@/lib/catalog";
import {
  AI_DISCLOSURE, WIDGET_DAILY_LIMIT, addToCart, calendarByDay, captureLead, cartTotals, searchProducts,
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
        <div className="max-w-[92%]">
          <p className={`whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${m.from === "visitor" ? "bg-moss text-white" : "bg-paper"}`}>{m.text}</p>
          {m.sequence?.filter((o) => o.kind === "cards").map((o, i) => o.kind === "cards" && (
            <div key={i} className="mt-2 flex gap-2 overflow-x-auto pb-1">{o.cards.map((c) =>
              <article key={c.title} className="w-52 shrink-0 rounded-2xl border border-line bg-paper p-3">
                {c.imageUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={c.imageUrl} alt={c.title} className="h-20 w-full rounded-xl object-cover" />
                  : <div className="flex h-20 items-center justify-center rounded-xl bg-card text-sm font-black">No photo yet</div>}
                <h4 className="mt-2 text-sm font-bold">{c.title}</h4><p className="text-xs text-muted">{c.subtitle}</p>
                <div className="mt-2 space-y-1">{c.buttons.map((b) => b.url
                  ? <a key={b.title} href={b.url} className="block rounded-full bg-moss px-3 py-1.5 text-center text-xs font-bold text-white">{b.title}</a>
                  : <span key={b.title} className="block rounded-full bg-moss px-3 py-1.5 text-center text-xs font-bold text-white">{b.title}</span>)}</div>
              </article>)}</div>))}
        </div>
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

export function ShopPage({ initialBrain = seedBrain }: { initialBrain?: Brain }) {
  const [brain, setBrain] = useState<Brain>(initialBrain);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [zone, setZone] = useState("");
  const [discount, setDiscount] = useState(0);
  const [offerCode, setOfferCode] = useState("");
  const [query, setQuery] = useState(""); const [category, setCategory] = useState("");
  const [variant, setVariant] = useState<Record<string, string>>({});
  const [customer, setCustomer] = useState({ name: "", phone: "", address: "" });
  const [leadPhone, setLeadPhone] = useState("");
  const [msg, setMsg] = useState("");
  const [tracking, setTracking] = useState("");
  const totals = cartTotals(cart, brain, zone, discount, offerCode || undefined);
  const products = searchProducts(brain, query, category);
  const open = brain.shop?.open !== false;
  const saveBrain = (b: Brain) => { setBrain(b);
    fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "brain", brain: b }) }).catch(() => {}); };
  const checkout = async () => {
    const r = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: cart, zone, ...customer, discountReq: discount, offerCode: offerCode || undefined, source: "Website" }) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(data.error ?? "Checkout failed."); return; }
    setTracking(data.trackingPath ?? data.statusPath ?? "");
    setMsg(`Order ${data.order.id} — Pending Website, total ${bdt(data.order.total)} COD${data.order.delivery === null ? " (delivery charge later)" : ""}. Team queue te geche (demo), human confirm korben. Nothing charged.`);
    setCart([]);
  };
  const lead = (kind: "abandoned-cart" | "stock-notify", productId?: string) => {
    const r = captureLead(brain, { kind, phone: leadPhone || customer.phone, productId, cart });
    if (r.error) { setMsg(r.error); return; }
    saveBrain(r.brain); setMsg(r.duplicate ? "Already captured (demo) — no message sent." : "Captured (demo) — restock/abandoned follow-up queue, no message sent yet.");
  };

  return <div className="mx-auto w-full max-w-5xl p-4 sm:p-8">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-sm font-semibold text-muted">Shop website · demo · /shop · {brain.shop?.slug}</p>
        <h1 className="text-3xl font-black">{brain.shop?.name ?? "Demo Gadget House"}</h1>
        <p className="mt-1 text-sm text-muted">Sample catalog, prices from the same brain the AI uses. Cash on Delivery only — online payment not connected.</p>
      </div>
      <span className="flex gap-2">
        <button className={ghost} onClick={() => saveBrain({ ...brain, shop: { open: !open, slug: brain.shop?.slug ?? "demo-gadget-house", name: brain.shop?.name ?? "Demo Gadget House" } })}>
          {open ? "Close shop (demo toggle)" : "Open shop"}</button>
        <a className={ghost} href="/widget">Chat with AI assistant</a>
      </span>
    </header>
    {!open && <p className="mt-4 rounded-2xl bg-card p-4 text-sm font-bold" role="status">Shop ekhon closed — order neya hocche na.</p>}
    <div className="mt-5 flex flex-wrap gap-2">
      <input className={`${input} max-w-xs`} placeholder="Search name / SKU / slug" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search products" />
      <button className={!category ? btn : ghost} onClick={() => setCategory("")}>All</button>
      {brain.categories.map((c) => <button key={c} className={category === c ? btn : ghost} onClick={() => setCategory(c)}>{c}</button>)}
    </div>
    <section className="mt-4 grid gap-4 sm:grid-cols-2">
      {products.map((p) => <article key={p.id} className={card}>
        <div className="flex items-start justify-between gap-3">
          {p.imageUrl?.startsWith("https://")
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={p.imageUrl} alt={p.name} className="h-14 w-14 shrink-0 rounded-2xl object-cover" />
            : <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-paper text-lg font-black">{p.photoLabel}</div>}
          <span className="rounded-full bg-paper px-2 py-1 text-xs font-semibold">{p.stock > 0 ? `Stock ${p.stock}` : "Out of stock"}</span>
        </div>
        <h2 className="mt-3 font-bold">{p.name}</h2>
        <p className="text-sm text-muted">{p.category} · {p.sku} · /landing/{productSlug(p)}{p.variants.length ? ` · ${p.variants.map((v) => `${v.label}: ${v.stock}`).join(", ")}` : ""}</p>
        {p.variants.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{p.variants.map((v) =>
          <button key={v.label} disabled={v.stock <= 0} aria-pressed={variant[p.id] === v.label}
            className={variant[p.id] === v.label ? btn : ghost} onClick={() => setVariant({ ...variant, [p.id]: v.label })}>
            {v.label} ({v.stock > 0 ? v.stock : "out"})</button>)}</div>}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <b>{bdt(p.priceBdt)}</b>
          <span className="flex flex-wrap gap-2">
            <a className={btn} href={`/order/${p.id}`}>Order</a>
            <a className={ghost} href={`/landing/${productSlug(p)}`}>Details</a>
            <button className={ghost} disabled={p.stock <= 0 || !open} onClick={() => {
              const r = addToCart(cart, p.id, 1, brain, variant[p.id]); setCart(r.cart); setMsg(r.error ?? `${p.name}${variant[p.id] ? ` (${variant[p.id]})` : ""} added to cart.`);
            }}>Add to cart</button>
            {p.stock <= 0 && <button className={ghost} onClick={() => lead("stock-notify", p.id)}>Notify me</button>}
          </span>
        </div>
        <p className="mt-2 text-xs text-muted">Delivery {brain.delivery.map((d) => `${d.zone} ${bdt(d.chargeBdt)} (ETA ${d.eta})`).join(" · ")}</p>
      </article>)}
      {products.length === 0 && <p className="rounded-2xl bg-card p-4 text-sm text-muted">No live product matches.</p>}
    </section>
    <section className={`${card} mt-4`}>
      <h2 className="text-xl font-bold">Cart + COD checkout</h2>
      {totals.lines.length === 0 ? <p className="mt-2 text-sm text-muted">Cart is empty.</p> :
        <ul className="mt-2 space-y-1 text-sm">{totals.lines.map((l, i) => <li key={i} className="flex justify-between gap-2">
          <span>{l.product.name}{l.variant ? ` (${l.variant})` : ""} × {l.qty}</span><b>{bdt(l.lineTotal)}</b></li>)}</ul>}
      <div className="mt-3 grid gap-2 sm:grid-cols-4">
        <select className={input} value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Delivery zone">
          <option value="">Zone unset — charge later</option><option>Dhaka</option><option>Outside Dhaka</option>
        </select>
        <input className={input} placeholder="Offer code e.g. WELCOME" value={offerCode} onChange={(e) => setOfferCode(e.target.value)} aria-label="Offer code" />
        <input className={input} type="number" min={0} value={discount} aria-label="Requested discount"
          onChange={(e) => setDiscount(Number(e.target.value) || 0)} placeholder="Discount ask (৳)" />
        <p className="rounded-xl bg-paper px-3 py-2 text-sm">{shopSummary(totals)}
          <span className="block text-xs text-muted">{totals.discountReason === "offer-applied" ? `Coupon applied, cap ${bdt(totals.discountCap)}.` : "Public discount needs a valid offer code."}</span></p>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <input className={input} placeholder="Your name" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
        <input className={input} placeholder="Mobile 01XXXXXXXXX" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} />
        <input className={input} placeholder="Delivery address" value={customer.address} onChange={(e) => setCustomer({ ...customer, address: e.target.value })} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={btn} disabled={!open} onClick={checkout}>Place COD order</button>
        <input className={`${input} max-w-56`} placeholder="Phone for notify / abandoned cart" value={leadPhone} onChange={(e) => setLeadPhone(e.target.value)} />
        <button className={ghost} onClick={() => lead("abandoned-cart")}>Save cart — remind me</button>
      </div>
      {msg && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm" role="status">{msg}
        {tracking && <> <a className="font-bold underline" href={tracking}>Track order</a></>}</p>}
    </section>
  </div>;
}

export function WebsitePage() {
  const [origin, setOrigin] = useState("https://your-domain.example");
  const [domains, setDomains] = useState("");
  const [domainMsg, setDomainMsg] = useState("");
  useEffect(() => { setOrigin(window.location.origin);
    fetch("/api/orders?brain=1").then((r) => r.json()).then((d) => setDomains((d.brain?.widget?.allowedDomains ?? []).join(", "))).catch(() => {}); }, []);
  return <div className="mt-6 min-w-0 space-y-4">
    <Note>Phase 7 surfaces, demo-labelled. Website widget answers from the catalog with <b>AI disclosure</b>, {WIDGET_DAILY_LIMIT} messages/visitor/day, cursor polling. Shop is COD demo; online payment stays gated (Phase 5).</Note>
    <section className={card}>
      <h2 className="text-xl font-bold">Website chat widget</h2>
      <p className="mt-1 text-sm text-muted">Paste this embed script on the shop website. It opens <code>/widget</code> in a panel; voice button stays disabled until an STT provider key is set.</p>
      <pre className="mt-3 overflow-x-auto rounded-2xl bg-paper p-3 text-xs">{widgetEmbedSnippet(origin)}</pre>
      <h3 className="mt-5 font-bold">Widget domain allowlist</h3>
      <p className="mt-1 text-sm text-muted">Empty = demo open. Set domains to enforce — other origins get 403. Widget AI replies debit 1 credit (saved/clarify free), ledger server-side.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input className={`${input} max-w-md`} placeholder="shop.example, www.shop.example" value={domains} onChange={(e) => setDomains(e.target.value)} aria-label="Allowed widget domains" />
        <button className={btn} onClick={async () => {
          let local = null; try { local = JSON.parse(localStorage.getItem("cbot-brain-v1") ?? "null"); } catch {}
          if (!local?.products) { setDomainMsg("Open Products once first so the full local brain exists — public snapshot cannot be saved back."); return; }
          const brain = { ...local, widget: { allowedDomains: domains.split(",").map((x: string) => x.trim()).filter(Boolean) } };
          const r = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "brain", brain }) });
          setDomainMsg(r.ok ? "Allowlist saved to shared brain." : "Save blocked: login as ADMIN (database) or owner key required — nothing changed.");
        }}>Save allowlist</button>
      </div>
      {domainMsg && <p className="mt-2 text-sm" role="status">{domainMsg}</p>}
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
