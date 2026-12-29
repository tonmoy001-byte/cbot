import { bdt, isLive, productSlug, type Brain, type Product } from "./catalog";

/**
 * P0 welcome sequence + cards (clean-room).
 * Ordered outbound steps sent free on a customer's first message, once.
 * Media steps need a public https URL the owner supplies; without one the
 * step falls back to honest text — nothing is faked or invented.
 */

export type StepKind = "text" | "image" | "video" | "audio" | "product-cards" | "category-buttons";
export type SequenceStep = {
  id: string; kind: StepKind; title: string; body: string;
  url?: string; productIds?: string[]; enabled: boolean; delayMs: number;
};
export type WelcomeConfig = { enabled: boolean; trigger: "first-message"; steps: SequenceStep[] };

export type CardButton = { title: string; payload?: string; url?: string };
export type OutCard = { title: string; subtitle: string; imageUrl?: string; buttons: CardButton[] };
export type Outbound =
  | { kind: "text"; text: string; free: boolean; source: string; delayMs?: number }
  | { kind: "media"; media: "image" | "video" | "audio"; url: string; caption?: string; free: boolean; source: string; delayMs?: number }
  | { kind: "cards"; cards: OutCard[]; free: boolean; source: string; delayMs?: number }
  | { kind: "quick-replies"; text: string; replies: { title: string; payload: string }[]; free: boolean; source: string; delayMs?: number };

export const seedWelcome: WelcomeConfig = {
  enabled: true,
  trigger: "first-message",
  steps: [
    { id: "w1", kind: "text", title: "Greeting (short Bangla)", enabled: true, delayMs: 0,
      body: "আসসালামু আলাইকুম! আমি cbot AI সহকারী। দাম, stock আর order — সব এখানেই হবে।" },
    { id: "w2", kind: "audio", title: "Owner voice note", enabled: false, delayMs: 600, url: "",
      body: "Owner voice note ekhane ashbe — public https audio URL din, tarpor on korun." },
    { id: "w3", kind: "image", title: "Offer image", enabled: false, delayMs: 600, url: "",
      body: "Offer image ekhane ashbe — public https image URL din, tarpor on korun." },
    { id: "w4", kind: "video", title: "Product video", enabled: false, delayMs: 600, url: "",
      body: "Product video ekhane ashbe — public https video URL din, tarpor on korun." },
    { id: "w5", kind: "product-cards", title: "Best sellers", enabled: true, delayMs: 600,
      body: "Amader best seller gula:", productIds: ["p1", "p3", "p4"] },
    { id: "w6", kind: "category-buttons", title: "Category buttons", enabled: true, delayMs: 400,
      body: "Kon category dekhben?" },
  ],
};

const httpsUrl = (u?: string) => {
  if (!u) return null;
  try { const x = new URL(u.trim()); return x.protocol === "https:" ? x.toString() : null; } catch { return null; }
};
export const isHttpsUrl = (u?: string) => httpsUrl(u) !== null;

/** Sanitize editor input: bounded steps/text, https-only media, sane delays. */
export function normalizeWelcome(raw: unknown): WelcomeConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<WelcomeConfig>;
  const kinds: StepKind[] = ["text", "image", "video", "audio", "product-cards", "category-buttons"];
  const steps = (Array.isArray(r.steps) ? r.steps : seedWelcome.steps).slice(0, 12).map((s, i) => {
    const x = (s ?? {}) as Partial<SequenceStep>;
    return {
      id: String(x.id ?? `w${i + 1}`).slice(0, 40),
      kind: kinds.includes(x.kind as StepKind) ? (x.kind as StepKind) : "text",
      title: String(x.title ?? "Step").slice(0, 80),
      body: String(x.body ?? "").slice(0, 640),
      url: x.url ? String(x.url).slice(0, 500) : undefined,
      productIds: Array.isArray(x.productIds) ? x.productIds.map(String).slice(0, 10) : undefined,
      enabled: x.enabled !== false,
      delayMs: Math.min(5000, Math.max(0, Number(x.delayMs) || 0)),
    } satisfies SequenceStep;
  });
  return { enabled: r.enabled !== false, trigger: "first-message", steps };
}

export const orderPagePath = (productId: string) => `/order/${encodeURIComponent(productId)}`;
export const payload = {
  order: (id: string) => `CBOT_ORDER:${id}`,
  details: (id: string) => `CBOT_DETAILS:${id}`,
  category: (c: string) => `CBOT_CATEGORY:${c}`,
};
export function parsePayload(p: string): { action: "order" | "details" | "category"; value: string } | null {
  const m = /^CBOT_(ORDER|DETAILS|CATEGORY):(.+)$/.exec(p.trim());
  if (!m) return null;
  return { action: m[1].toLowerCase() as "order" | "details" | "category", value: m[2] };
}

/** One product card: photo (if owner supplied), name, price, code, stock, Order/Details. */
export const productPagePath = (productId: string) => `/landing/${encodeURIComponent(productId)}`;
export const productLandingPath = (p: Product) => `/landing/${encodeURIComponent(productSlug(p))}`;
export function productCard(p: Product, origin?: string): OutCard {
  // AiPraktor spec: exactly 2 buttons. With a public origin both open pages
  // (Order -> checkout page, Details -> product page); without one they are
  // postback payloads the chat handler resolves. Never a fake URL.
  const base = origin ? httpsUrl(origin) : null;
  const buttons: CardButton[] = base
    ? [{ title: "Order korun", url: new URL(orderPagePath(p.id), base).toString() },
       { title: "Details", url: new URL(productLandingPath(p), base).toString() }]
    : [{ title: "Order korun", payload: payload.order(p.id) },
       { title: "Details", payload: payload.details(p.id) }];
  return {
    title: p.name.slice(0, 80),
    subtitle: `${bdt(p.priceBdt)}, ${p.stock > 0 ? `stock ${p.stock}` : "stock out"} · code ${p.sku}`.slice(0, 80),
    imageUrl: httpsUrl(p.imageUrl) ?? undefined,
    buttons,
  };
}
export const productCards = (products: Product[], origin?: string) =>
  products.slice(0, 10).map((p) => productCard(p, origin));

export function categoryReplies(brain: Brain) {
  return brain.categories.slice(0, 13).map((c) => ({ title: c.slice(0, 20), payload: payload.category(c) }));
}
export function categoryProducts(brain: Brain, category: string) {
  return brain.products.filter((p) => isLive(p) && p.category.toLowerCase() === category.toLowerCase());
}

/** Resolve enabled steps to ordered outbound messages. All welcome steps are free. */
export function resolveWelcome(config: WelcomeConfig, brain: Brain, origin?: string): Outbound[] {
  if (!config.enabled) return [];
  const out: Outbound[] = [];
  for (const step of config.steps) {
    if (!step.enabled) continue;
    if (step.kind === "text") {
      if (step.body.trim()) out.push({ kind: "text", text: step.body.trim(), free: true, source: `welcome:${step.id}`, delayMs: step.delayMs });
    } else if (step.kind === "image" || step.kind === "video" || step.kind === "audio") {
      const url = httpsUrl(step.url);
      if (url) out.push({ kind: "media", media: step.kind, url, caption: step.body.trim() || undefined, free: true, source: `welcome:${step.id}`, delayMs: step.delayMs });
      else if (step.body.trim()) out.push({ kind: "text", text: step.body.trim(), free: true, source: `welcome:${step.id}:media-fallback`, delayMs: step.delayMs });
    } else if (step.kind === "product-cards") {
      const chosen = (step.productIds?.length
        ? step.productIds.flatMap((id) => brain.products.filter((p) => p.id === id))
        : brain.products.filter((p) => isLive(p) && p.stock > 0)).slice(0, 10);
      if (step.body.trim()) out.push({ kind: "text", text: step.body.trim(), free: true, source: `welcome:${step.id}`, delayMs: step.delayMs });
      if (chosen.length) out.push({ kind: "cards", cards: productCards(chosen, origin), free: true, source: `welcome:${step.id}`, delayMs: step.delayMs });
    } else if (step.kind === "category-buttons") {
      out.push({ kind: "quick-replies", text: step.body.trim() || "Kon category dekhben?", replies: categoryReplies(brain), free: true, source: `welcome:${step.id}`, delayMs: step.delayMs });
    }
  }
  return out;
}

/** Short respectful Bangla/Banglish product line (2 lines max), card carries the rest. */
export function shortProductLine(p: Product, lang: "bn" | "banglish" | "en"): string {
  if (p.stock <= 0) return lang === "bn"
    ? `দুঃখিত, ${p.name} এখন stock-এ নেই।\nঅন্য product দেখুন নিচে।`
    : `Sorry, ${p.name} ekhon stock e nai.\nOnno product dekhun niche.`;
  return lang === "bn"
    ? `জি, আছে। ${p.name} — ${bdt(p.priceBdt)}।\nOrder করতে নিচের button চাপুন।`
    : `Ji, ache. ${p.name} — ${bdt(p.priceBdt)}.\nOrder korte niche button chapun.`;
}
export function detailsLine(p: Product): string {
  const variants = p.variants.length ? `\nOption: ${p.variants.map((v) => `${v.label} (${v.stock})`).join(", ")}` : "";
  return `${p.name} · code ${p.sku}\nDam ${bdt(p.priceBdt)}, stock ${p.stock}.${variants}\nOrder korte name, phone, address din — ba Order page button.`;
}

/** Receipt card for a created order, with status link button when origin known. */
export function receiptCard(order: { id: string; productName: string; qty: number; total: number; status: string; statusPath?: string },
  statusPath?: string, origin?: string): OutCard {
  const path = statusPath ?? order.statusPath ?? `/order/status/${order.id}`;
  const base = origin ? httpsUrl(origin) : null;
  const url = httpsUrl(path) ?? (base && path.startsWith("/") ? new URL(path, base).toString() : path.startsWith("/") ? path : undefined);
  return {
    title: `Order ${order.id}`.slice(0, 80),
    subtitle: `${order.productName} × ${order.qty} · total ${bdt(order.total)} COD · ${order.status}`.slice(0, 80),
    buttons: url ? [{ title: "Order status", url }] : [],
  };
}

/** Saved-reply slash picker: filter by shortcut/trigger/answer after "/". */
export function slashMatches<T extends { trigger: string; answer: string; shortcut?: string; name?: string }>(query: string, replies: T[]): T[] {
  const q = query.replace(/^\//, "").trim().toLowerCase();
  if (!query.startsWith("/")) return [];
  return replies.filter((r) =>
    !q || r.trigger.toLowerCase().includes(q) || (r.name ?? "").toLowerCase().includes(q) || r.answer.toLowerCase().includes(q) ||
    (r.shortcut ?? "").toLowerCase().includes(q)).slice(0, 8);
}
