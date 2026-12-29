// Phase 7 surfaces: website widget, shop, social scheduler, IG/WhatsApp/TikTok.
// Credential-gated, fail-closed. Nothing real is sent or published without keys.
import { answer, bdt, cappedDiscount, findDelivery, findProduct, isLive, searchProducts, type Brain, type LeadCapture } from "./catalog";
import { productCard, resolveWelcome, defaultWelcome, type Outbound } from "./sequence";
import { createPublicOrder, orderStore, type OrderStore } from "./orders";
export { searchProducts };

let seq = 9000;
const id = (p: string) => `${p}${++seq}`;
export type FetchFn = (url: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
export type AdapterResult = { ok: boolean; status: string; detail?: string };

// ---------- Website chat widget ----------
export const WIDGET_DAILY_LIMIT = 200;
export const AI_DISCLOSURE = "You are chatting with an AI assistant (cbot). A human can take over anytime — type 'human'.";
export type WidgetMessage = { seq: number; visitorId: string; from: "visitor" | "ai"; text: string; at: number; source?: string; sequence?: Outbound[] };
export type WidgetLedgerLine = { id: string; type: "ai-reply" | "saved-reply" | "clarify" | "handover"; credits: number; balanceAfter: number; note: string; at: number };
export type WidgetStore = { messages: WidgetMessage[]; counts: Record<string, number>; nextSeq: number; credits: number; ledger: WidgetLedgerLine[] };
export const createWidgetStore = (credits = 50): WidgetStore => ({ messages: [], counts: {}, nextSeq: 1, credits, ledger: [] });
export function widgetDomainAllowed(origin: string | undefined, allowedDomains: string[] = []): boolean {
  if (!allowedDomains.length) return true; // not configured yet (demo) — owner sets list to enforce
  if (!origin) return false;
  let host = origin.toLowerCase();
  try { host = new URL(origin).host.toLowerCase(); } catch { host = host.replace(/^https?:\/\//, "").split("/")[0]; }
  return allowedDomains.map((d) => d.toLowerCase().replace(/^https?:\/\//, "").split("/")[0])
    .some((d) => host === d || host.endsWith(`.${d}`));
}

/** Day key in Asia/Dhaka so the 200/day limit resets at local midnight. */
export function dhakaDayKey(now: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
}

export function postWidgetMessage(
  store: WidgetStore, visitorId: string, text: string, brain: Brain, now = Date.now(),
  opts: { origin?: string; allowedDomains?: string[] } = {},
): { store: WidgetStore; reply?: WidgetMessage; error?: string; status: number; remaining: number; credits?: number } {
  store = { ...createWidgetStore(), ...store }; // tolerate stores saved before credits existed
  if (!widgetDomainAllowed(opts.origin, opts.allowedDomains ?? brain.widget?.allowedDomains ?? []))
    return { store, error: "Widget domain not allowed for this shop.", status: 403, remaining: WIDGET_DAILY_LIMIT, credits: store.credits };
  const clean = text.trim().slice(0, 2000);
  if (!visitorId || !clean) return { store, error: "visitorId and message required.", status: 400, remaining: WIDGET_DAILY_LIMIT };
  const key = `${visitorId}:${dhakaDayKey(now)}`;
  const used = store.counts[key] ?? 0;
  if (used >= WIDGET_DAILY_LIMIT)
    return { store, error: `Daily limit reached (${WIDGET_DAILY_LIMIT} messages/visitor/day). Please try tomorrow or contact the shop directly.`, status: 429, remaining: 0 };
  const visitorMsg: WidgetMessage = { seq: store.nextSeq, visitorId, from: "visitor", text: clean, at: now };
  const a = /\bhuman\b|মানুষ/.test(clean.toLowerCase())
    ? { text: "Handover requested — a human agent will reply here. (Demo: no human is connected yet.)", source: "handover" }
    : answer(clean, brain);
  const charge = a.source === "saved-reply" || a.source === "clarify" ? 0 : 1;
  if (charge > 0 && store.credits < charge)
    return { store, error: "No credits left (demo) — assistant cannot reply, no charge.", status: 402, remaining: WIDGET_DAILY_LIMIT - used, credits: store.credits };
  const firstForVisitor = !store.messages.some((m) => m.visitorId === visitorId);
  const matched = findProduct(clean, brain);
  const cards: Outbound[] = matched && a.source === "mock-ai"
    ? [{ kind: "cards", cards: [productCard(matched, opts.origin)], free: true, source: "product-card" }] : [];
  const sequence = [...(firstForVisitor ? resolveWelcome(defaultWelcome, brain, opts.origin) : []), ...cards];
  const welcomeText = sequence?.map((o) => o.kind === "cards"
    ? o.cards.map((c) => `${c.title} — ${c.subtitle}`).join("\n")
    : o.kind === "media" ? (o.caption ?? o.url) : o.text).join("\n");
  const reply: WidgetMessage = {
    seq: store.nextSeq + 1, visitorId, from: "ai", at: now, source: a.source, sequence,
    text: firstForVisitor ? `${AI_DISCLOSURE}\n${welcomeText}` + (a.source === "saved-reply" ? "" : `\n${a.text}`) : a.text,
  };
  const credits = store.credits - charge;
  const next: WidgetStore = {
    messages: [...store.messages, visitorMsg, reply].slice(-2000),
    counts: { ...store.counts, [key]: used + 1 },
    nextSeq: store.nextSeq + 2, credits,
    ledger: [{ id: id("wl"), type: a.source === "saved-reply" ? "saved-reply" : a.source === "clarify" ? "clarify" : a.source === "handover" ? "handover" : "ai-reply",
      credits: charge, balanceAfter: credits, note: `Widget reply (${a.source})`, at: now } as WidgetLedgerLine, ...store.ledger].slice(0, 200),
  };
  return { store: next, reply, status: 200, remaining: WIDGET_DAILY_LIMIT - used - 1, credits };
}

/** Cursor polling: only messages after `after` seq for this visitor. */
export function pollWidgetMessages(store: WidgetStore, visitorId: string, after = 0) {
  const messages = store.messages.filter((m) => m.visitorId === visitorId && m.seq > after);
  return { messages, cursor: messages.length ? messages[messages.length - 1].seq : after };
}

export const widgetVoiceStatus = (env: Record<string, string | undefined> = process.env) => ({
  configured: Boolean(env.MODEL_PROVIDER_API_KEY && env.STT_MODEL),
  status: env.MODEL_PROVIDER_API_KEY && env.STT_MODEL ? "stt-configured-unverified" : "not_connected",
  note: "Widget voice button uses the Phase 4 STT adapter. Without a model key it is disabled — no fake transcript.",
});

export const widgetEmbedSnippet = (origin = "https://your-domain.example") =>
  `<script src="${origin}/cbot-widget.js" data-shop="cbot" async></script>`;

// ---------- Shop website (demo, COD, payment gated) ----------
export type CartItem = { productId: string; qty: number; variant?: string };
export function addToCart(cart: CartItem[], productId: string, qty: number, brain: Brain, variant?: string): { cart: CartItem[]; error?: string } {
  const p = brain.products.find((x) => x.id === productId && isLive(x));
  if (!p) return { cart, error: "Product not in catalog." };
  if (brain.shop && !brain.shop.open) return { cart, error: "Shop is closed right now." };
  if (p.stock <= 0) return { cart, error: `${p.name} is out of stock.` };
  let cap = p.stock; let label: string | undefined;
  if (p.variants.length) {
    const v = p.variants.find((x) => x.label.toLowerCase() === String(variant ?? "").trim().toLowerCase());
    if (!v) return { cart, error: `Size/option choose korun: ${p.variants.map((x) => x.label).join(", ")}.` };
    cap = Math.min(p.stock, v.stock); label = v.label;
  }
  if (cap <= 0) return { cart, error: `${p.name}${label ? ` (${label})` : ""} is out of stock.` };
  const same = (i: CartItem) => i.productId === productId && (i.variant ?? "") === (label ?? "");
  const existing = cart.find(same)?.qty ?? 0;
  const nextQty = Math.min(cap, existing + Math.max(1, qty));
  const next = cart.filter((i) => !same(i));
  if (nextQty > 0) next.push({ productId, qty: nextQty, variant: label });
  return { cart: next, error: nextQty < existing + qty ? `Only ${cap} in stock — cart capped.` : undefined };
}
export function cartTotals(cart: CartItem[], brain: Brain, zoneQuery: string, requestedDiscount = 0, offerCode?: string) {
  const lines = cart.flatMap((i) => {
    const p = brain.products.find((x) => x.id === i.productId);
    return p ? [{ product: p, qty: i.qty, variant: i.variant, lineTotal: p.priceBdt * i.qty }] : [];
  });
  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const rule = findDelivery(zoneQuery, brain);
  const delivery = !lines.length ? 0 : rule ? (rule.freeAboveBdt !== null && subtotal >= rule.freeAboveBdt ? 0 : rule.chargeBdt) : null;
  const firstCode = lines[0]?.product.sku;
  const { cap, discount, reason } = cappedDiscount(requestedDiscount, brain, { offerCode, productCode: firstCode });
  const appliedDiscount = Math.min(discount, subtotal);
  return {
    lines, subtotal, delivery, zone: rule?.zone ?? null, discount: appliedDiscount, discountCap: cap, discountReason: reason,
    total: delivery === null ? null : subtotal + delivery - appliedDiscount,
  };
}
const BD_PHONE = /^(?:\+?880|0)1[3-9]\d{8}$/;
export function checkoutCod(
  cart: CartItem[], brain: Brain,
  customer: { name: string; phone: string; address: string; zone?: string; offerCode?: string; discountReq?: number },
  now = Date.now(), store: OrderStore = orderStore(),
): { order?: { id: string; totalBdt: number; status: string; payment: string; demo: true; statusPath?: string; trackingPath?: string; fakeScore?: unknown }; error?: string } {
  if (!cart.length) return { error: "Cart is empty." };
  if (brain.shop && !brain.shop.open) return { error: "Shop is closed right now — order neya hocche na." };
  if (!customer.name.trim() || !customer.address.trim()) return { error: "Name and address required for COD." };
  if (!BD_PHONE.test(customer.phone.replace(/[\s-]/g, ""))) return { error: "Enter a valid Bangladeshi mobile number (01XXXXXXXXX)." };
  const t = cartTotals(cart, brain, customer.zone ?? "", customer.discountReq ?? 0, customer.offerCode);
  if (customer.offerCode && t.discountReason === "offer-code-invalid") return { error: "Offer code valid na." };
  if (customer.offerCode && t.discountReason === "special-offer-product-not-allowed") return { error: "Ei special offer cart er product er jonno na." };
  // Persist as Pending Website order: tracking link + team queue + stock + fake-order score.
  const r = createPublicOrder(store, brain, {
    productId: cart[0].productId, items: cart.map((i) => ({ productId: i.productId, variant: i.variant, qty: i.qty })),
    zone: customer.zone, name: customer.name, phone: customer.phone, address: customer.address,
    discountReq: customer.discountReq ?? 0, offerCode: customer.offerCode, source: "Website",
  }, now);
  if (r.error || !r.order) return { error: r.error ?? "Checkout failed." };
  return {
    order: {
      id: r.order.id, totalBdt: r.order.total, status: "Pending Website",
      payment: "Cash on Delivery — online payment not connected (bKash gated, Phase 5)", demo: true,
      statusPath: r.statusPath, trackingPath: r.statusPath, fakeScore: r.order.fakeScore,
    },
  };
}
/** Abandoned-cart / stock-notify capture (demo store on brain; no message sent). */
export function captureLead(brain: Brain, input: { kind: LeadCapture["kind"]; phone: string; productId?: string; cart?: CartItem[] }, now = Date.now()) {
  const phone = input.phone.replace(/[\s-]/g, "");
  if (!BD_PHONE.test(phone)) return { brain, error: "Enter a valid Bangladeshi mobile number (01XXXXXXXXX)." };
  if (input.kind === "stock-notify" && !brain.products.some((p) => p.id === input.productId))
    return { brain, error: "Product not in catalog." };
  if (input.kind === "abandoned-cart" && !input.cart?.length) return { brain, error: "Cart is empty." };
  const leads = brain.leads ?? [];
  if (leads.some((l) => l.kind === input.kind && l.phone === phone && l.productId === input.productId))
    return { brain, lead: leads.find((l) => l.kind === input.kind && l.phone === phone), duplicate: true };
  const lead: LeadCapture = { id: id("lead-"), kind: input.kind, phone, productId: input.productId,
    cart: input.cart?.map((i) => ({ productId: i.productId, variant: i.variant, qty: i.qty })), at: now, status: "captured-demo" };
  return { brain: { ...brain, leads: [lead, ...leads].slice(0, 1000) }, lead };
}
export const shopSummary = (t: ReturnType<typeof cartTotals>) =>
  t.total === null ? `Subtotal ${bdt(t.subtotal)} — choose delivery zone for total.` :
  `Subtotal ${bdt(t.subtotal)} + delivery ${t.delivery === 0 ? "free" : bdt(t.delivery!)}${t.discount ? ` − discount ${bdt(t.discount)}` : ""} = ${bdt(t.total)}`;

// ---------- Social scheduler (publish gated) ----------
export type SocialPlatform = "facebook" | "instagram" | "tiktok";
export type SocialPost = {
  id: string; text: string; platforms: SocialPlatform[]; scheduledAt: number;
  status: "scheduled" | "blocked-not-connected" | "published" | "cancelled";
  results: { platform: SocialPlatform; status: string }[]; createdAt: number;
};
export function createSocialPost(text: string, platforms: SocialPlatform[], scheduledAt: number, now = Date.now()):
  { post?: SocialPost; error?: string } {
  if (!text.trim()) return { error: "Post text required." };
  if (!platforms.length) return { error: "Choose at least one platform." };
  if (text.length > 2200) return { error: "Post too long (max 2200 characters)." };
  return { post: { id: id("SP-"), text: text.trim(), platforms, scheduledAt, status: "scheduled", results: [], createdAt: now } };
}
export const dueSocialPosts = (posts: SocialPost[], now = Date.now()) =>
  posts.filter((p) => p.status === "scheduled" && p.scheduledAt <= now);
export const calendarByDay = (posts: SocialPost[]) => {
  const map: Record<string, SocialPost[]> = {};
  for (const p of [...posts].sort((a, b) => a.scheduledAt - b.scheduledAt)) {
    const day = dhakaDayKey(p.scheduledAt);
    (map[day] ??= []).push(p);
  }
  return map;
};

// ---------- Channel adapters (all fail-closed) ----------
export type SurfacesConfig = {
  igAccessToken?: string; igUserId?: string; graphVersion: string;
  waAccessToken?: string; waPhoneNumberId?: string; waVerifyToken?: string; waAppSecret?: string;
  tiktokAccessToken?: string; tiktokOpenId?: string;
};
export const getSurfacesConfig = (env: Record<string, string | undefined> = process.env): SurfacesConfig => ({
  igAccessToken: env.IG_ACCESS_TOKEN || env.PAGE_ACCESS_TOKEN || undefined,
  igUserId: env.IG_USER_ID || undefined,
  graphVersion: env.META_GRAPH_VERSION || "v21.0",
  waAccessToken: env.WHATSAPP_ACCESS_TOKEN || undefined,
  waPhoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || undefined,
  waVerifyToken: env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || undefined,
  waAppSecret: env.META_APP_SECRET || undefined,
  tiktokAccessToken: env.TIKTOK_ACCESS_TOKEN || undefined,
  tiktokOpenId: env.TIKTOK_OPEN_ID || undefined,
});
export const surfacesHealth = (c: SurfacesConfig) => ({
  instagram: { configured: Boolean(c.igAccessToken && c.igUserId), status: c.igAccessToken && c.igUserId ? "token-present-unverified" : "not_connected" },
  whatsapp: { configured: Boolean(c.waAccessToken && c.waPhoneNumberId), status: c.waAccessToken && c.waPhoneNumberId ? "token-present-unverified" : "not_connected", route: "official WhatsApp Business API only — no linked-device/QR route" },
  tiktok: { configured: Boolean(c.tiktokAccessToken), status: c.tiktokAccessToken ? "token-present-unverified" : "not_connected" },
});

async function graphPost(fetchFn: FetchFn, url: string, token: string, body: unknown): Promise<AdapterResult> {
  try {
    const r = await fetchFn(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const data = (await r.json().catch(() => ({}))) as { id?: string; messages?: { id: string }[]; error?: { message?: string } };
    if (!r.ok) return { ok: false, status: "provider_error", detail: data.error?.message ?? `HTTP ${r.status}` };
    return { ok: true, status: "sent", detail: data.id ?? data.messages?.[0]?.id };
  } catch (e) { return { ok: false, status: "network_error", detail: String(e) }; }
}

/** Instagram DM reply via Meta Graph (IG account linked to Page). */
export async function sendInstagramReply(c: SurfacesConfig, recipientId: string, text: string, fetchFn: FetchFn = fetch as FetchFn): Promise<AdapterResult> {
  if (!c.igAccessToken || !c.igUserId) return { ok: false, status: "not_configured", detail: "IG_ACCESS_TOKEN / IG_USER_ID not set — nothing sent." };
  return graphPost(fetchFn, `https://graph.facebook.com/${c.graphVersion}/${c.igUserId}/messages`, c.igAccessToken,
    { recipient: { id: recipientId }, message: { text } });
}

/** Social publish per platform; every platform gated independently. */
export async function publishSocialPost(c: SurfacesConfig, post: SocialPost, fetchFn: FetchFn = fetch as FetchFn): Promise<SocialPost> {
  const results: SocialPost["results"] = [];
  for (const platform of post.platforms) {
    if (platform === "facebook") {
      results.push({ platform, status: "not_configured: PAGE_ACCESS_TOKEN + Page publish permission required (Phase 3)" });
    } else if (platform === "instagram") {
      results.push({ platform, status: c.igAccessToken && c.igUserId ? "media-container-required: image/video upload step not run in demo" : "not_configured: IG_ACCESS_TOKEN / IG_USER_ID not set" });
    } else {
      results.push({ platform, status: c.tiktokAccessToken ? "upload-required: video upload step not run in demo" : "not_configured: TIKTOK_ACCESS_TOKEN not set" });
    }
  }
  void fetchFn; // publish HTTP steps run only after owner connects accounts + media upload
  const published = results.every((r) => r.status === "published");
  return { ...post, results, status: published ? "published" : "blocked-not-connected" };
}
export async function runDueSocial(posts: SocialPost[], c: SurfacesConfig, now = Date.now(), fetchFn: FetchFn = fetch as FetchFn) {
  const due = dueSocialPosts(posts, now);
  const updated = new Map<string, SocialPost>();
  for (const p of due) updated.set(p.id, await publishSocialPost(c, p, fetchFn));
  return { posts: posts.map((p) => updated.get(p.id) ?? p), processed: due.length, published: [...updated.values()].filter((p) => p.status === "published").length };
}

// ---------- WhatsApp official Business API ----------
export const WA_WINDOW_MS = 24 * 3600_000;
export type WaSend =
  | { kind: "text"; to: string; text: string; lastCustomerAt: number }
  | { kind: "template"; to: string; templateName: string; language?: string };
/** Free-form text only inside 24h customer-service window; outside = approved template only. */
export function whatsappWindowCheck(send: WaSend, now = Date.now()): { allowed: boolean; reason: string } {
  if (send.kind === "template") return { allowed: true, reason: "Approved template message — allowed outside the 24h window." };
  if (now - send.lastCustomerAt <= WA_WINDOW_MS) return { allowed: true, reason: "Inside 24h customer-service window." };
  return { allowed: false, reason: "Outside 24h window — free-form text blocked, use an approved template." };
}
export async function sendWhatsApp(c: SurfacesConfig, send: WaSend, now = Date.now(), fetchFn: FetchFn = fetch as FetchFn): Promise<AdapterResult> {
  if (!c.waAccessToken || !c.waPhoneNumberId)
    return { ok: false, status: "not_configured", detail: "WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID not set — nothing sent. Official API only, no linked-device route." };
  const check = whatsappWindowCheck(send, now);
  if (!check.allowed) return { ok: false, status: "window_expired", detail: check.reason };
  const body = send.kind === "template"
    ? { messaging_product: "whatsapp", to: send.to, type: "template", template: { name: send.templateName, language: { code: send.language ?? "bn" } } }
    : { messaging_product: "whatsapp", to: send.to, type: "text", text: { body: send.text } };
  return graphPost(fetchFn, `https://graph.facebook.com/${c.graphVersion}/${c.waPhoneNumberId}/messages`, c.waAccessToken, body);
}
export type WaEvent = { from: string; type: string; text?: string; providerMessageId?: string; at?: number };
export function parseWhatsAppWebhook(payload: unknown): WaEvent[] {
  const events: WaEvent[] = [];
  const entries = (payload as { entry?: unknown[] })?.entry ?? [];
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes ?? [];
    for (const change of changes) {
      const value = (change as { value?: { messages?: Record<string, unknown>[] } })?.value;
      for (const m of value?.messages ?? []) {
        events.push({
          from: String(m.from ?? ""), type: String(m.type ?? "unknown"),
          text: (m.text as { body?: string })?.body,
          providerMessageId: m.id ? String(m.id) : undefined,
          at: m.timestamp ? Number(m.timestamp) * 1000 : undefined,
        });
      }
    }
  }
  return events;
}

// ---------- TikTok comments adapter (gated) ----------
export async function replyTikTokComment(c: SurfacesConfig, videoId: string, commentId: string, text: string, fetchFn: FetchFn = fetch as FetchFn): Promise<AdapterResult> {
  if (!c.tiktokAccessToken) return { ok: false, status: "not_configured", detail: "TIKTOK_ACCESS_TOKEN not set — nothing sent." };
  try {
    const r = await fetchFn("https://open.tiktokapis.com/v2/comment/reply/", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.tiktokAccessToken}` },
      body: JSON.stringify({ video_id: videoId, comment_id: commentId, text }),
    });
    if (!r.ok) return { ok: false, status: "provider_error", detail: `HTTP ${r.status}` };
    return { ok: true, status: "sent" };
  } catch (e) { return { ok: false, status: "network_error", detail: String(e) }; }
}

export const emptySocialPosts = (): SocialPost[] => [];
/** Test fixture only. */
export const fixtureSocialPosts = (now = Date.now()): SocialPost[] => [
  { id: "SP-DEMO-1", text: "Demo post: new earbuds stock arrived (sample, not published).", platforms: ["facebook", "instagram"], scheduledAt: now + 86400_000, status: "scheduled", results: [], createdAt: now },
  { id: "SP-DEMO-2", text: "Demo TikTok caption: unboxing (sample, not published).", platforms: ["tiktok"], scheduledAt: now + 2 * 86400_000, status: "scheduled", results: [], createdAt: now },
];
