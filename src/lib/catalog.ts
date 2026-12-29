export type Variant = { label: string; stock: number };
export type Product = { id: string; sku: string; name: string; aliases: string[]; category: string; priceBdt: number; stock: number; variants: Variant[]; photoLabel: string; imageUrl?: string; description?: string; slug?: string; status?: "draft" | "live"; compareAtBdt?: number };
export type Knowledge = { id: string; question: string; answer: string; keywords: string[]; source?: "faq" | "paste" | "upload" | "unknown-resolved"; sourceName?: string };
export type SavedReply = { id: string; name?: string; trigger: string; answer: string; shortcut?: string; scope?: "shared" | "personal"; triggerType?: "exact" | "keyword"; variables?: Record<string, string>; productIds?: string[]; messages?: string[] };
export type DeliveryRule = { id: string; zone: string; aliases: string[]; chargeBdt: number; freeAboveBdt: number | null; eta: string };
export type Offer = { id: string; code: string; maxDiscountBdt: number; active: boolean; allowedCodes?: string[] };
export type IndexLedgerLine = { id: string; source: string; documents: number; chunks: number; status: string; at: number };
export type UnknownRecord = { key: string; question: string; count: number; firstAt: number; lastAt: number; status: "open" | "draft" | "resolved"; draftAnswer?: string };
export type LeadCapture = { id: string; kind: "abandoned-cart" | "stock-notify"; phone: string; productId?: string; cart?: { productId: string; variant?: string; qty: number }[]; at: number; status: "captured-demo" };
export type Brain = { products: Product[]; categories: string[]; knowledge: Knowledge[]; savedReplies: SavedReply[]; delivery: DeliveryRule[]; offers: Offer[];
  instructions?: string; instructionExamples?: { customer: string; reply: string }[];
  shop?: { open: boolean; slug: string; name: string }; widget?: { allowedDomains: string[] };
  autoSuggest?: boolean; bannedPhones?: string[]; unknowns?: UnknownRecord[]; leads?: LeadCapture[]; indexLedger?: IndexLedgerLine[] };

/** Test fixture only — never used as runtime/app data. */
export const fixtureBrain: Brain = {
  categories: ["Audio", "Charging", "Apparel", "Accessories"],
  products: [
    { id: "p1", sku: "DEMO-001", name: "Wireless earbuds (demo)", aliases: ["earbuds", "earbud", "ইয়ারবাড"], category: "Audio", priceBdt: 1450, stock: 18, variants: [{ label: "Black", stock: 10 }, { label: "White", stock: 8 }], photoLabel: "EB", slug: "wireless-earbuds", status: "live", description: "Demo wireless earbuds." },
    { id: "p2", sku: "DEMO-002", name: "USB-C fast charger (demo)", aliases: ["charger", "চার্জার"], category: "Charging", priceBdt: 850, stock: 0, variants: [{ label: "20W", stock: 0 }], photoLabel: "CH", slug: "usb-c-fast-charger", status: "live", description: "Demo USB-C fast charger." },
    { id: "p3", sku: "DEMO-003", name: "Phone stand (demo)", aliases: ["stand", "স্ট্যান্ড"], category: "Accessories", priceBdt: 450, stock: 32, variants: [], photoLabel: "PS", slug: "phone-stand", status: "live", description: "Demo phone stand." },
    { id: "p4", sku: "DEMO-004", name: "Cotton T-shirt (demo)", aliases: ["t-shirt", "tshirt", "টি-শার্ট", "gengi"], category: "Apparel", priceBdt: 650, stock: 12, variants: [{ label: "M", stock: 12 }, { label: "L", stock: 0 }, { label: "XL", stock: 0 }], photoLabel: "TS", slug: "cotton-t-shirt", status: "live", description: "Demo cotton T-shirt." },
  ],
  knowledge: [
    { id: "k1", question: "Warranty ache?", answer: "Demo shop policy: 7-day replacement for manufacturing defects. Keep the invoice.", keywords: ["warranty", "ওয়ারেন্টি", "replacement"] },
    { id: "k2", question: "Payment kivabe?", answer: "Demo shop policy: Cash on Delivery available. Advance may be needed outside Dhaka — human will confirm.", keywords: ["payment", "cod", "cash", "পেমেন্ট", "টাকা"] },
    { id: "k3", question: "Return policy?", answer: "Demo shop policy: unused product can be returned within 3 days with invoice.", keywords: ["return", "ফেরত", "refund"] },
  ],
  savedReplies: [
    { id: "s1", name: "Delivery time", trigger: "delivery time", shortcut: "delivery", scope: "shared", triggerType: "keyword", productIds: [], answer: "Saved reply (free): Dhaka delivery usually 1–2 working days, outside Dhaka 2–4 working days. Demo policy." },
    { id: "s2", name: "Shop hours", trigger: "shop open", shortcut: "hours", scope: "shared", triggerType: "keyword", productIds: [], answer: "Saved reply (free): Demo shop is open 10am–9pm every day." },
  ],
  delivery: [
    { id: "d1", zone: "Dhaka", aliases: ["dhaka", "ঢাকা", "inside dhaka"], chargeBdt: 60, freeAboveBdt: 2000, eta: "1-2 working days" },
    { id: "d2", zone: "Outside Dhaka", aliases: ["outside", "chattogram", "khulna", "rajshahi", "sylhet", "barishal", "ঢাকার বাইরে"], chargeBdt: 120, freeAboveBdt: 3000, eta: "2-4 working days" },
  ],
  offers: [{ id: "o1", code: "WELCOME", maxDiscountBdt: 100, active: true, allowedCodes: [] }],
  instructions: "Answer only from catalog/knowledge. Disclose AI. Never invent price, discount or stock.",
  instructionExamples: [], shop: { open: true, slug: "demo-gadget-house", name: "Demo Gadget House" },
  widget: { allowedDomains: [] }, autoSuggest: true, bannedPhones: [], unknowns: [], leads: [], indexLedger: [],
};

/** Runtime default: no products, no policies, no invented shop facts. Owner adds real data in dashboard (DB). */
export const emptyBrain: Brain = {
  categories: [], products: [], knowledge: [], savedReplies: [], delivery: [], offers: [],
  instructions: "Answer only from catalog/knowledge. Disclose AI. Never invent price, discount or stock.",
  instructionExamples: [], shop: { open: true, slug: "", name: "" },
  widget: { allowedDomains: [] }, autoSuggest: true, bannedPhones: [], unknowns: [], leads: [], indexLedger: [],
};

export const normalize = (s: string) => s.toLowerCase().trim();
export type Lang = "bn" | "banglish" | "en";
export function detectLang(q: string): Lang {
  if (/[\u0980-\u09FF]/.test(q)) return "bn";
  if (/\b(dam|koto|ache|chai|lagbe|kivabe|koydin|bhai|apu|diben|hobe)\b/i.test(q)) return "banglish";
  return "en";
}
export const bdt = (n: number) => `৳${n.toLocaleString("en-BD")}`;

export const slugify = (v: string) => v.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
export const productSlug = (p: Product) => p.slug || slugify(p.name.replace(" (demo)", "")) || p.id;
export const isLive = (p: Product) => p.status !== "draft";

/** Exact trigger beats keyword; >1 keyword hit = conflict (suppress, never guess). */
export function savedReplyMatch(q: string, brain: Brain) {
  const n = normalize(q).replace(/[?.!]+$/, "");
  const exact = brain.savedReplies.filter((r) => normalize(r.trigger) === n);
  if (exact.length === 1) return { status: "match" as const, reply: exact[0], hits: exact };
  if (exact.length > 1) return { status: "conflict" as const, reply: null, hits: exact };
  const hits = brain.savedReplies.filter((r) => (r.triggerType ?? "keyword") === "keyword" && n.includes(normalize(r.trigger)));
  if (hits.length === 1) return { status: "match" as const, reply: hits[0], hits };
  if (hits.length > 1) return { status: "conflict" as const, reply: null, hits };
  return { status: "none" as const, reply: null, hits: [] as SavedReply[] };
}
export function matchSavedReply(q: string, brain: Brain) { return savedReplyMatch(q, brain).reply; }

export const SAVED_LIMITS = { shared: 300, personal: 100, messagesPerReply: 5, productsPerReply: 10 };
export function validateSavedReply(brain: Brain, input: Partial<SavedReply>, excludeId?: string): string[] {
  const errors: string[] = [];
  const name = (input.name ?? "").trim(), trigger = (input.trigger ?? "").trim(), answerText = (input.answer ?? "").trim();
  const shortcut = (input.shortcut ?? "").trim().replace(/^\//, "").toLowerCase();
  const scope = input.scope ?? "shared";
  if (!name) errors.push("name required");
  if (!trigger) errors.push("trigger required");
  if (!answerText) errors.push("answer required");
  if (shortcut && !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(shortcut)) errors.push("shortcut must be letters/numbers/-/_ (no spaces)");
  const others = brain.savedReplies.filter((r) => r.id !== excludeId);
  if (shortcut && others.some((r) => (r.shortcut ?? "").toLowerCase() === shortcut)) errors.push(`shortcut /${shortcut} already used`);
  if (name && others.some((r) => (r.name ?? "").toLowerCase() === name.toLowerCase())) errors.push("name already used");
  if (others.filter((r) => (r.scope ?? "shared") === scope).length >= SAVED_LIMITS[scope]) errors.push(`${scope} limit ${SAVED_LIMITS[scope]} reached`);
  const messages = [answerText, ...(input.messages ?? [])].filter((m) => m.trim());
  if (messages.length > SAVED_LIMITS.messagesPerReply) errors.push(`max ${SAVED_LIMITS.messagesPerReply} messages per reply`);
  const productIds = input.productIds ?? [];
  if (productIds.length > SAVED_LIMITS.productsPerReply) errors.push(`max ${SAVED_LIMITS.productsPerReply} products per reply`);
  for (const pid of productIds) if (!brain.products.some((x) => x.id === pid)) errors.push(`product not in catalog: ${pid}`);
  return errors;
}
export function addSavedReply(brain: Brain, input: Partial<SavedReply>): { brain: Brain; error?: string; reply?: SavedReply } {
  const errors = validateSavedReply(brain, input);
  if (errors.length) return { brain, error: errors.join("; ") };
  const reply: SavedReply = {
    id: input.id ?? `s${Date.now()}`, name: input.name!.trim().slice(0, 80), trigger: input.trigger!.trim().slice(0, 120),
    answer: input.answer!.trim().slice(0, 2000), shortcut: input.shortcut?.trim().replace(/^\//, "").toLowerCase() || undefined,
    scope: input.scope ?? "shared", triggerType: input.triggerType ?? "keyword",
    variables: input.variables ?? {}, productIds: [...new Set(input.productIds ?? [])],
    messages: (input.messages ?? []).map((m) => m.trim().slice(0, 2000)).filter(Boolean),
  };
  return { brain: { ...brain, savedReplies: [...brain.savedReplies, reply] }, reply };
}
/** Render with variables (reply defaults overridden by send-time vars). Missing var blocks send. */
export function renderSavedReply(reply: SavedReply, vars: Record<string, string> = {}) {
  const all = { ...(reply.variables ?? {}), ...vars };
  const templates = [reply.answer, ...(reply.messages ?? [])];
  const needed = [...new Set(templates.flatMap((t) => [...t.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1])))];
  const missing = needed.filter((v) => !all[v]?.trim());
  if (missing.length) return { ok: false as const, error: `missing variable: ${missing.join(", ")}`, messages: [] as string[] };
  return { ok: true as const, error: undefined, messages: templates.map((t) => needed.reduce((x, v) => x.replaceAll(`{{${v}}}`, all[v]), t)) };
}
/** Deterministic auto-suggest: token overlap vs trigger/name/answer, stable tie-break. */
export function suggestSavedReply(query: string, brain: Brain) {
  if (brain.autoSuggest === false) return null;
  const tokens = new Set(normalize(query).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((t) => t.length > 2));
  if (!tokens.size) return null;
  let best: { reply: SavedReply; score: number } | null = null;
  for (const reply of brain.savedReplies) {
    const hay = new Set(normalize(`${reply.name ?? ""} ${reply.trigger} ${reply.shortcut ?? ""}`).split(/\s+/));
    const score = [...tokens].filter((t) => hay.has(t)).length;
    if (score > 0 && (!best || score > best.score)) best = { reply, score };
  }
  return best ? { ...best, chip: `Suggest: ${best.reply.name ?? best.reply.trigger}` } : null;
}
/** Rewrite is model-gated: never fake a rewrite. Guard keeps numbers/links if a model ever runs. */
export function rewriteGuard(original: string, candidate: string) {
  const nums = (t: string) => [...t.matchAll(/\d[\d,.]*/g)].map((m) => m[0]).sort().join(",");
  const links = (t: string) => [...t.matchAll(/https?:\/\/\S+/g)].map((m) => m[0]).sort().join(",");
  return nums(original) === nums(candidate) && links(original) === links(candidate);
}
export function rewriteSavedReply(text: string, env: Record<string, string | undefined> = process.env) {
  if (!env.MODEL_PROVIDER_API_KEY || !env.MODEL_NAME)
    return { ok: false, status: "not_configured" as const, text, note: "AI rewrite gated: MODEL_PROVIDER_API_KEY + MODEL_NAME not set — original kept, nothing rewritten." };
  return { ok: false, status: "gated" as const, text, note: "Model configured but live rewrite not run in demo — original kept (numbers/links guard ready)." };
}

export function findProduct(q: string, brain: Brain) {
  const n = normalize(q);
  const byCode = brain.products.find((p) => n === normalize(p.sku) || n === normalize(p.id) || n === productSlug(p)
    || new RegExp(`\\b${p.sku.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(q));
  if (byCode) return byCode;
  const scored = brain.products.map((p) => {
    const hits = [...p.aliases, p.name.replace(" (demo)", "")].filter((a) => a && n.includes(normalize(a)));
    return { p, score: Math.max(0, ...hits.map((a) => a.length)) };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return scored[0]?.p ?? null;
}
export function searchProducts(brain: Brain, query = "", category = "") {
  const n = normalize(query);
  return brain.products.filter(isLive).filter((p) => !category || p.category.toLowerCase() === category.toLowerCase())
    .filter((p) => !n || [p.name, p.sku, productSlug(p), p.category, ...p.aliases].some((x) => normalize(x).includes(n)));
}
export function validateProduct(brain: Brain, input: Partial<Product>, excludeId?: string): string[] {
  const errors: string[] = [];
  if (!input.name?.trim()) errors.push("name required");
  if (!input.sku?.trim() || !/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(input.sku.trim())) errors.push("valid SKU required");
  if (!Number.isFinite(input.priceBdt) || (input.priceBdt ?? 0) <= 0 || !Number.isInteger(input.priceBdt)) errors.push("price must be a positive whole BDT");
  if (!Number.isInteger(input.stock) || (input.stock ?? -1) < 0) errors.push("stock must be 0 or more (whole)");
  if (!input.category?.trim()) errors.push("category required");
  if (input.imageUrl && !/^https:\/\//.test(input.imageUrl.trim())) errors.push("photo must be a public https URL");
  if (input.compareAtBdt !== undefined && input.compareAtBdt !== null && input.compareAtBdt < (input.priceBdt ?? 0)) errors.push("compare-at price cannot be below price");
  const others = brain.products.filter((p) => p.id !== excludeId);
  if (input.sku && others.some((p) => p.sku.toLowerCase() === input.sku!.trim().toLowerCase())) errors.push("SKU already used");
  const slug = input.slug ? slugify(input.slug) : input.name ? slugify(input.name) : "";
  if (slug && others.some((p) => productSlug(p) === slug)) errors.push("slug already used");
  for (const v of input.variants ?? []) if (!v.label.trim() || !Number.isInteger(v.stock) || v.stock < 0) errors.push(`variant ${v.label || "?"} stock invalid`);
  return errors;
}
export function upsertProduct(brain: Brain, input: Partial<Product> & { id?: string }): { brain: Brain; error?: string; product?: Product } {
  const existing = input.id ? brain.products.find((p) => p.id === input.id) : undefined;
  const merged: Product = { ...(existing ?? { aliases: [], variants: [], photoLabel: "PR" } as unknown as Product), ...input,
    name: (input.name ?? existing?.name ?? "").trim(), sku: (input.sku ?? existing?.sku ?? "").trim().toUpperCase(),
    slug: slugify(input.slug ?? existing?.slug ?? input.name ?? existing?.name ?? "") || undefined,
    imageUrl: input.imageUrl?.trim() || undefined, id: existing?.id ?? input.id ?? `p${Date.now()}` };
  merged.photoLabel = merged.photoLabel || merged.name.slice(0, 2).toUpperCase();
  if (!merged.aliases?.length) merged.aliases = [merged.name.toLowerCase()];
  const errors = validateProduct(brain, merged, existing?.id);
  if (errors.length) return { brain, error: errors.join("; ") };
  return { product: merged, brain: { ...brain, products: existing ? brain.products.map((p) => p.id === merged.id ? merged : p) : [...brain.products, merged] } };
}
/** Decrement/restore stock on the caller-owned brain (server store clone). Error = no change. */
export function adjustStock(brain: Brain, items: { productId: string; variant?: string | null; qty: number }[], delta: 1 | -1): string | null {
  for (const i of items) {
    const p = brain.products.find((x) => x.id === i.productId);
    if (!p) return "Product not in catalog.";
    if (delta < 0 && p.stock < i.qty) return `Stock ${p.stock} only — order not created.`;
    const v = i.variant ? p.variants.find((x) => x.label.toLowerCase() === i.variant!.toLowerCase()) : undefined;
    if (i.variant && !v) return `Size/option choose korun: ${p.variants.map((x) => x.label).join(", ")}.`;
    if (delta < 0 && v && v.stock < i.qty) return `${v.label} stock ${v.stock} only — order not created.`;
  }
  for (const i of items) {
    const p = brain.products.find((x) => x.id === i.productId)!;
    p.stock = Math.max(0, p.stock + delta * i.qty);
    const v = i.variant ? p.variants.find((x) => x.label.toLowerCase() === i.variant!.toLowerCase()) : undefined;
    if (v) v.stock = Math.max(0, v.stock + delta * i.qty);
  }
  return null;
}
export function findDelivery(q: string, brain: Brain) {
  const n = normalize(q);
  return [...brain.delivery].sort((a, b) => b.zone.length - a.zone.length).find((d) => d.aliases.some((a) => n.includes(normalize(a)))) ?? null;
}
export const findOffer = (brain: Brain, code?: string) =>
  code ? brain.offers.find((o) => o.active && o.code.toUpperCase() === code.trim().toUpperCase()) ?? null : null;
/**
 * Public discount requires a valid offer code; special offers only for
 * allowedCodes (product SKUs) when listed. Operator/internal discount is
 * capped only (opts.internal) — never reachable from public surfaces.
 */
export function cappedDiscount(requested: number, brain: Brain, opts: { offerCode?: string; productCode?: string; internal?: boolean } = {}) {
  const offer = findOffer(brain, opts.offerCode);
  const allowed = !offer?.allowedCodes?.length || (opts.productCode
    ? offer.allowedCodes.map((c) => c.toUpperCase()).includes(opts.productCode.toUpperCase()) : false);
  const cap = opts.internal
    ? Math.max(0, ...brain.offers.filter((o) => o.active).map((o) => o.maxDiscountBdt))
    : offer && allowed ? offer.maxDiscountBdt : 0;
  return { cap, discount: Math.min(Math.max(0, requested), cap), offer: offer?.code ?? null,
    reason: requested <= 0 ? "none" : opts.internal ? "operator-capped" : !opts.offerCode ? "offer-code-required"
      : !offer ? "offer-code-invalid" : !allowed ? "special-offer-product-not-allowed" : "offer-applied" };
}
export function quote(product: Product, qty: number, rule: DeliveryRule | null, requestedDiscount: number, brain: Brain,
  opts: { offerCode?: string; internal?: boolean } = {}) {
  const subtotal = product.priceBdt * Math.max(1, qty);
  const delivery = rule ? (rule.freeAboveBdt !== null && subtotal >= rule.freeAboveBdt ? 0 : rule.chargeBdt) : null;
  const d = cappedDiscount(requestedDiscount, brain, { ...opts, productCode: product.sku });
  return { subtotal, delivery, discount: d.discount, cap: d.cap, offer: d.offer, discountReason: d.reason,
    total: delivery === null ? null : subtotal + delivery - d.discount };
}

// Knowledge: precedence exact question > keyword score > pasted/uploaded chunk.
export function searchKnowledge(brain: Brain, query: string) {
  const n = normalize(query).replace(/[?.!]+$/, "");
  const scored = brain.knowledge.map((k) => {
    const exact = normalize(k.question).replace(/[?.!]+$/, "") === n ? 100 : 0;
    const kw = k.keywords.filter((w) => w && n.includes(normalize(w)));
    const chunk = (k.source === "paste" || k.source === "upload") && kw.length ? 1 : 0;
    return { k, score: exact + kw.reduce((s, w) => s + 10 + w.length, 0) + chunk };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return scored[0]?.k ?? null;
}
export function askKnowledge(brain: Brain, query: string) {
  const k = searchKnowledge(brain, query);
  return k ? { found: true, answer: k.answer, source: k.source ?? "faq", id: k.id }
    : { found: false, answer: "Knowledge e ei bishoye kichu nai — guess kore bolbo na. Human ke jiggesh korun.", source: "none", id: null };
}
export function parseKnowledgeText(text: string, sourceName: string, source: "paste" | "upload" = "paste"): Knowledge[] {
  return text.split(/\n\s*\n/).map((chunk) => chunk.trim()).filter((c) => c.length >= 10).slice(0, 100).map((chunk, i) => {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    const heading = lines[0].replace(/^#+\s*/, "").slice(0, 120);
    const body = lines.slice(1).join(" ") || heading;
    const keywords = [...new Set(normalize(chunk).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 3))].slice(0, 24);
    return { id: `k-${source}-${Date.now()}-${i}`, question: heading, answer: body.slice(0, 2000), keywords, source, sourceName };
  });
}
export function addKnowledgeText(brain: Brain, text: string, sourceName: string, source: "paste" | "upload" = "paste", now = Date.now()) {
  if (source === "upload" && !/\.(txt|md)$/i.test(sourceName)) return { brain, error: "Only .txt / .md upload supported (demo).", added: 0 };
  const entries = parseKnowledgeText(text, sourceName, source);
  if (!entries.length) return { brain, error: "No usable text chunks found.", added: 0 };
  const next = { ...brain, knowledge: [...brain.knowledge, ...entries] };
  const indexed = indexBrain(next, sourceName, now);
  return { brain: indexed.brain, added: entries.length, ledger: indexed.entry };
}
export function indexBrain(brain: Brain, source = "catalog+knowledge", now = Date.now()) {
  const entry: IndexLedgerLine = { id: `idx-${now}`, source, documents: brain.products.length + brain.knowledge.length,
    chunks: brain.knowledge.length, status: "mock indexed (local only, no embeddings provider)", at: now };
  return { brain: { ...brain, indexLedger: [entry, ...(brain.indexLedger ?? [])].slice(0, 50) }, entry };
}
export function recordUnknown(brain: Brain, question: string, now = Date.now()): Brain {
  const key = normalize(question).replace(/\s+/g, " ").slice(0, 200);
  if (!key) return brain;
  const items = brain.unknowns ?? [];
  const found = items.find((i) => i.key === key && i.status !== "resolved");
  const unknowns = found ? items.map((i) => i === found ? { ...i, count: i.count + 1, lastAt: now } : i)
    : [{ key, question: question.trim().slice(0, 500), count: 1, firstAt: now, lastAt: now, status: "open" as const }, ...items];
  return { ...brain, unknowns };
}
export function resolveUnknownToKnowledge(brain: Brain, key: string, draftAnswer?: string) {
  const item = (brain.unknowns ?? []).find((i) => i.key === key);
  const answerText = (draftAnswer ?? item?.draftAnswer ?? "").trim();
  if (!item || !answerText) return { brain, error: "Teach a draft answer first, then resolve." };
  const entry: Knowledge = { id: `k-unknown-${Date.now()}`, question: item.question, answer: answerText.slice(0, 2000),
    keywords: [...new Set(normalize(item.question).split(/\s+/).filter((w) => w.length > 2))].slice(0, 16), source: "unknown-resolved" };
  return { brain: { ...brain, knowledge: [...brain.knowledge, entry],
    unknowns: (brain.unknowns ?? []).map((i) => i.key === key ? { ...i, status: "resolved" as const, draftAnswer: answerText } : i) }, entry };
}

export type Answer = { text: string; source: "saved-reply" | "mock-ai" | "clarify" | "handover"; lang: Lang; mockCredit: number; facts: string[] };

const GREETING = /^(hi+|hello|hey|salam|assalamu alaikum|assalamualaikum|আসসালামু আলাইকুম|হাই|হ্যালো)( bhai| apu| vai)?[!.?\s]*$/i;
const HUMAN_REQUEST = /\b(human|agent|manush|owner|malik)\b|মানুষ|মালিক|human er sathe|manusher sathe/i;
const ANGRY = /\b(angry|complaint|ovijog|rag|birokto|faltu|baje service|khub kharap)\b|অভিযোগ|রাগ|বিরক্ত/i;
const ORDER_INTENT = /\b(order|kinte chai|kinbo|lagbe|nibo|confirm korte chai)\b|অর্ডার|কিনতে চাই|লাগবে/i;

export function answer(query: string, brain: Brain, opts: { variables?: Record<string, string>; offerCode?: string } = {}): Answer {
  const lang = detectLang(query);
  const n = normalize(query);
  // Pure greeting is a free saved reply — never a catalog no-match/handover.
  // Greeting + product ("hi, earbuds dam koto") falls through to product match.
  if (GREETING.test(n)) {
    return {
      text: lang === "bn"
        ? "আসসালামু আলাইকুম! আমি cbot AI সহকারী। কোন product-এর দাম বা stock জানতে চান? যেমন: earbuds, charger, phone stand, T-shirt।"
        : "Assalamu alaikum! Ami cbot AI assistant. Kon product er dam ba stock jante chan? Example: earbuds, charger, phone stand, T-shirt.",
      source: "saved-reply", lang, mockCredit: 0, facts: ["saved:greeting"],
    };
  }
  if (HUMAN_REQUEST.test(n) || ANGRY.test(n)) {
    return { text: "Thik ache, human agent er kache handover korchi. Ektu opekkha korun — human ekhanei reply diben.", source: "handover", lang, mockCredit: 1, facts: [ANGRY.test(n) ? "angry-or-complaint" : "explicit-human-request"] };
  }
  const savedMatch = savedReplyMatch(query, brain);
  if (savedMatch.status === "conflict")
    return { text: `Ekadhik saved reply match koreche (${savedMatch.hits.map((h) => h.name ?? h.trigger).join(", ")}) — guess kore auto-answer dibo na. Konta chan bolun, ba human lagle 'human' likhun.`, source: "clarify", lang, mockCredit: 0, facts: ["saved-conflict-suppressed", ...savedMatch.hits.map((h) => `saved:${h.trigger}`)] };
  if (savedMatch.reply) {
    const rendered = renderSavedReply(savedMatch.reply, opts.variables ?? {});
    if (!rendered.ok) return { text: `Saved reply pathate ${rendered.error} — human confirm korben.`, source: "clarify", lang, mockCredit: 0, facts: [`saved:${savedMatch.reply.trigger}`, "saved-missing-variable"] };
    return { text: rendered.messages.join("\n"), source: "saved-reply", lang, mockCredit: 0,
      facts: [`saved:${savedMatch.reply.trigger}`, ...(savedMatch.reply.productIds ?? []).map((id) => `saved-product:${id}`)] };
  }
  // Published instruction examples affect replies (operator-approved wording).
  const example = (brain.instructionExamples ?? []).find((e) => normalize(e.customer) === n
    || (normalize(e.customer).length > 8 && n.includes(normalize(e.customer))));
  if (example) return { text: example.reply, source: "mock-ai", lang, mockCredit: 1, facts: ["instruction-example"] };
  const knowledgeHit = searchKnowledge(brain, query);
  const priceIntent = /(dam|price|koto|stock|ache|order|total|discount|kinte|lagbe)/.test(n);
  if (knowledgeHit && !priceIntent)
    return { text: knowledgeHit.answer, source: "mock-ai", lang, mockCredit: 1, facts: [`knowledge:${knowledgeHit.id}`, `knowledge-source:${knowledgeHit.source ?? "faq"}`] };
  const product = findProduct(query, brain);
  const rule = findDelivery(query, brain);
  const discountReq = Number((n.match(/(\d+)\s*(taka|tk|৳)?\s*(discount|char|ছাড়)/) ?? n.match(/discount\s*(\d+)/) ?? [])[1] ?? 0);
  const offerCode = opts.offerCode ?? brain.offers.find((o) => o.active && new RegExp(`\\b${o.code}\\b`, "i").test(query))?.code;
  const qty = Number((n.match(/(\d+)\s*(?:ta(?![a-z])|pcs|piece|টি)/) ?? [])[1] ?? 1);
  const wantsTotal = /(total|mot|সর্বমোট|delivery soho|soho koto)/.test(n);

  if (product && (wantsTotal || discountReq > 0)) {
    const q = quote(product, qty, rule, discountReq, brain, { offerCode });
    const facts = [`price:${product.priceBdt}`, `discount-cap:${q.cap}`];
    if (!rule) return { text: `${product.name}: ${bdt(product.priceBdt)} × ${qty} = ${bdt(q.subtotal)}. Delivery zone bolun (Dhaka / outside Dhaka) — zone chara total bolbo na, guess korbo na.`, source: "mock-ai", lang, mockCredit: 1, facts };
    const capNote = discountReq > 0 && q.discountReason === "offer-code-required" ? ` Discount pete valid offer code din (code chara public discount hobe na).`
      : discountReq > 0 && q.discountReason === "special-offer-product-not-allowed" ? ` Ei special offer ei product er jonno na (allowed product code list e nai).`
      : discountReq > q.cap && q.cap > 0 ? ` ${bdt(discountReq)} discount possible na — max cap ${bdt(q.cap)}, tai ${bdt(q.discount)} discount dilam.` : q.discount ? ` Discount ${bdt(q.discount)} (${q.offer}).` : "";
    return { text: `${product.name}: ${bdt(product.priceBdt)} × ${qty} = ${bdt(q.subtotal)}. Delivery (${rule.zone}) ${q.delivery === 0 ? "free" : bdt(q.delivery!)}.${capNote} Total ${bdt(q.total!)}. (Mock AI, catalog-grounded)`, source: "mock-ai", lang, mockCredit: 1, facts: [...facts, `delivery:${q.delivery}`, `total:${q.total}`] };
  }
  if (product) {
    const size = product.variants.find((v) => new RegExp(`\\b${v.label}\\b`, "i").test(query) || n.includes(`size ${normalize(v.label)}`));
    if (size) {
      return size.stock > 0
        ? { text: `${product.name} size ${size.label} ache — stock ${size.stock}, dam ${bdt(product.priceBdt)}.`, source: "mock-ai", lang, mockCredit: 1, facts: [`stock:${size.label}=${size.stock}`] }
        : { text: `Sorry, ${product.name} size ${size.label} stock e nai (0). Onno size dekhte paren: ${product.variants.filter((v) => v.stock > 0).map((v) => `${v.label} (${v.stock})`).join(", ") || "none"}. Ami stock invent korbo na.`, source: "mock-ai", lang, mockCredit: 1, facts: [`stock:${size.label}=0`] };
    }
    if (product.stock <= 0) return { text: `${product.name} ekhon stock out (0). Dam chilo ${bdt(product.priceBdt)}. Restock hole janabo — chaile onno product dekhte paren.`, source: "mock-ai", lang, mockCredit: 1, facts: ["stock:0"] };
    if (ORDER_INTENT.test(n)) {
      const q = quote(product, qty, rule, discountReq, brain, { offerCode });
      const total = rule ? ` Delivery (${rule.zone}) ${q.delivery === 0 ? "free" : bdt(q.delivery!)}, total ${bdt(q.total!)}.` : " Delivery zone (Dhaka / outside Dhaka) bolle total confirm korbo.";
      return { text: `Order korte paren: ${product.name} — ${bdt(product.priceBdt)}, stock ${product.stock}.${total} Confirm korte name, phone (01XXXXXXXXX), full address din.`, source: "mock-ai", lang, mockCredit: 1, facts: [`price:${product.priceBdt}`, `stock:${product.stock}`, "order-intent"] };
    }
    const intro = lang === "bn" ? "হ্যাঁ, আছে।" : lang === "banglish" ? "Hya, ache." : "Yes, in stock.";
    return { text: `${intro} ${product.name} — ${bdt(product.priceBdt)}, stock ${product.stock}${product.variants.length ? ` (${product.variants.map((v) => `${v.label}: ${v.stock}`).join(", ")})` : ""}. Order korte chaile name, phone, address din.`, source: "mock-ai", lang, mockCredit: 1, facts: [`price:${product.priceBdt}`, `stock:${product.stock}`] };
  }
  if (knowledgeHit) return { text: knowledgeHit.answer, source: "mock-ai", lang, mockCredit: 1, facts: [`knowledge:${knowledgeHit.id}`] };
  if (ORDER_INTENT.test(n)) return { text: "Order korte chaichen bujhlam. Kon product ta lagbe bolun — earbuds, charger, phone stand, na T-shirt? Product confirm hole name, phone, address nibo.", source: "clarify", lang, mockCredit: 0, facts: ["order-product-clarify"] };
  if (/(iphone|laptop|watch|shoe|juta|phone kin)/.test(n)) return { text: "Ei product amader demo catalog e nai, tai dam/stock guess kore bolbo na. Catalog e ache: earbuds, charger, phone stand, T-shirt — kontar details chan? Human lagle bolun 'human'.", source: "clarify", lang, mockCredit: 0, facts: ["unknown-product"] };
  return { text: "Bujhte parini. Kon product er dam/stock jante chan bolun — earbuds, charger, phone stand, na T-shirt? Human lagle bolun 'human'.", source: "clarify", lang, mockCredit: 0, facts: ["no-match"] };
}

export function answerHealth(brain: Brain) {
  const checks = [
    { name: "Unknown product not invented, clarifies", pass: answer("iPhone price koto?", brain).source === "clarify" && !/৳\d/.test(answer("iPhone price koto?", brain).text) },
    { name: "Greeting saved reply free", pass: answer("hi", brain).source === "saved-reply" && answer("hi", brain).mockCredit === 0 },
    { name: "Greeting plus earbuds grounded", pass: answer("hi, earbuds dam koto", brain).text.includes("৳1,450") },
    { name: "Out-of-stock size honest", pass: answer("T-shirt L size ache?", brain).text.includes("stock e nai") },
    { name: "Discount capped in code with offer code", pass: cappedDiscount(500, brain, { offerCode: "WELCOME", productCode: "DEMO-001" }).discount === 100 && answer("earbuds 500 taka discount WELCOME total dhaka", brain).text.includes("max cap") },
    { name: "Public discount without code refused", pass: answer("earbuds 500 taka discount total dhaka", brain).text.includes("offer code") && cappedDiscount(500, brain).discount === 0 },
    { name: "Delivery total maths", pass: quote(brain.products[0], 1, brain.delivery[0], 0, brain).total === 1510 },
    { name: "Saved reply before AI, free", pass: answer("delivery time koto?", brain).source === "saved-reply" && answer("delivery time", brain).mockCredit === 0 },
    { name: "No price without catalog match", pass: !/৳\d/.test(answer("kichu ekta chai", brain).text) },
  ];
  return checks;
}
export function mockIndex(brain: Brain) {
  const { entry } = indexBrain(brain);
  return { documents: entry.documents, chunks: entry.chunks, status: entry.status, at: new Date(entry.at).toISOString(), entry };
}
