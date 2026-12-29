import { seedBrain, slugify, type Brain, type IndexLedgerLine, type LeadCapture, type UnknownRecord } from "./catalog";

/**
 * Single shared brain for server surfaces (widget, orders API, shop, landing).
 * In-memory until DB turn-on (documented demo): dashboard edits POST here via
 * /api/orders {action:"brain"} and every server surface reads the same copy.
 * Input is bounded/sanitized — never trust a posted brain wholesale.
 */
const g = globalThis as unknown as { __cbotBrain?: Brain };
const clone = (b: Brain): Brain => JSON.parse(JSON.stringify(b)) as Brain;

export function getBrain(): Brain {
  g.__cbotBrain ??= clone(seedBrain);
  return g.__cbotBrain;
}
export function resetBrain(): Brain {
  g.__cbotBrain = clone(seedBrain);
  return g.__cbotBrain;
}

const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
const num = (v: unknown, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const arr = <T,>(v: unknown, max: number): T[] => (Array.isArray(v) ? v.slice(0, max) : []) as T[];

export function normalizeBrain(raw: unknown): Brain | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<Brain>;
  if (!Array.isArray(r.products) || !Array.isArray(r.knowledge) || !Array.isArray(r.savedReplies)) return null;
  const brain: Brain = {
    categories: arr<string>(r.categories, 50).map((c) => str(c, 60)).filter(Boolean),
    products: arr<Record<string, unknown>>(r.products, 500).map((p) => ({
      id: str(p.id, 60), sku: str(p.sku, 40).toUpperCase(), name: str(p.name, 160),
      aliases: arr<string>(p.aliases, 30).map((a) => str(a, 80)),
      category: str(p.category, 60), priceBdt: Math.max(0, Math.floor(num(p.priceBdt))),
      stock: Math.max(0, Math.floor(num(p.stock))),
      variants: arr<Record<string, unknown>>(p.variants, 30).map((v) => ({ label: str(v.label, 40), stock: Math.max(0, Math.floor(num(v.stock))) })),
      photoLabel: str(p.photoLabel, 4) || "PR",
      imageUrl: /^https:\/\//.test(str(p.imageUrl, 500)) ? str(p.imageUrl, 500) : undefined,
      description: p.description ? str(p.description, 1000) : undefined,
      slug: p.slug ? slugify(str(p.slug, 80)) : undefined,
      status: p.status === "draft" ? "draft" as const : "live" as const,
      compareAtBdt: p.compareAtBdt ? Math.max(0, Math.floor(num(p.compareAtBdt))) : undefined,
    })).filter((p) => p.id && p.name && p.sku),
    knowledge: arr<Record<string, unknown>>(r.knowledge, 1000).map((k) => ({
      id: str(k.id, 80), question: str(k.question, 300), answer: str(k.answer, 2000),
      keywords: arr<string>(k.keywords, 30).map((w) => str(w, 60)),
      source: (["faq", "paste", "upload", "unknown-resolved"].includes(String(k.source)) ? k.source : "faq") as Brain["knowledge"][number]["source"],
      sourceName: k.sourceName ? str(k.sourceName, 120) : undefined,
    })).filter((k) => k.id && k.answer),
    savedReplies: arr<Record<string, unknown>>(r.savedReplies, 400).map((s) => ({
      id: str(s.id, 60), name: s.name ? str(s.name, 80) : undefined, trigger: str(s.trigger, 120),
      answer: str(s.answer, 2000), shortcut: s.shortcut ? str(s.shortcut, 32).replace(/^\//, "").toLowerCase() : undefined,
      scope: s.scope === "personal" ? "personal" as const : "shared" as const,
      triggerType: s.triggerType === "exact" ? "exact" as const : "keyword" as const,
      variables: s.variables && typeof s.variables === "object"
        ? Object.fromEntries(Object.entries(s.variables as Record<string, unknown>).slice(0, 20).map(([k, v]) => [str(k, 40), str(v, 200)])) : {},
      productIds: arr<string>(s.productIds, 10).map((x) => str(x, 60)),
      messages: arr<string>(s.messages, 4).map((m) => str(m, 2000)),
    })).filter((s) => s.id && s.trigger && s.answer),
    delivery: arr<Record<string, unknown>>(r.delivery, 50).map((d) => ({
      id: str(d.id, 60), zone: str(d.zone, 80), aliases: arr<string>(d.aliases, 30).map((a) => str(a, 80)),
      chargeBdt: Math.max(0, Math.floor(num(d.chargeBdt))),
      freeAboveBdt: d.freeAboveBdt === null || d.freeAboveBdt === undefined ? null : Math.max(0, Math.floor(num(d.freeAboveBdt))),
      eta: str(d.eta, 60),
    })).filter((d) => d.id && d.zone),
    offers: arr<Record<string, unknown>>(r.offers, 100).map((o) => ({
      id: str(o.id, 60), code: str(o.code, 40).toUpperCase(), maxDiscountBdt: Math.max(0, Math.floor(num(o.maxDiscountBdt))),
      active: o.active !== false, allowedCodes: arr<string>(o.allowedCodes, 100).map((c) => str(c, 40).toUpperCase()),
    })).filter((o) => o.id && o.code),
    instructions: r.instructions ? str(r.instructions, 4000) : undefined,
    instructionExamples: arr<Record<string, unknown>>(r.instructionExamples, 50)
      .map((e) => ({ customer: str(e.customer, 500), reply: str(e.reply, 2000) })).filter((e) => e.customer && e.reply),
    shop: r.shop ? { open: r.shop.open !== false, slug: slugify(str(r.shop.slug, 80)) || "demo-gadget-house", name: str(r.shop.name, 120) || "Demo Gadget House" } : clone(seedBrain).shop,
    widget: { allowedDomains: arr<string>(r.widget?.allowedDomains, 50).map((d) => str(d, 120).toLowerCase().replace(/^https?:\/\//, "").split("/")[0]).filter(Boolean) },
    autoSuggest: r.autoSuggest !== false,
    bannedPhones: arr<string>(r.bannedPhones, 500).map((p) => str(p, 20)),
    unknowns: arr<UnknownRecord>(r.unknowns, 500),
    leads: arr<LeadCapture>(r.leads, 1000),
    indexLedger: arr<IndexLedgerLine>(r.indexLedger, 50),
  };
  if (!brain.categories.length) brain.categories = clone(seedBrain).categories;
  if (!brain.delivery.length) brain.delivery = clone(seedBrain).delivery;
  return brain;
}

export function setBrain(raw: unknown): { brain?: Brain; error?: string } {
  const brain = normalizeBrain(raw);
  if (!brain) return { error: "Invalid brain payload." };
  g.__cbotBrain = brain;
  return { brain };
}

/** Public snapshot for shop/order pages: catalog facts only. Never leaks
 *  saved replies, instructions, banned phones, leads or unknown questions. */
export function publicBrain(brain: Brain = getBrain()): Brain {
  return {
    categories: brain.categories,
    products: brain.products.filter((p) => p.status !== "draft"),
    knowledge: [], savedReplies: [], delivery: brain.delivery,
    offers: brain.offers.map((o) => ({ ...o, code: "", allowedCodes: [] })),
    shop: brain.shop, widget: { allowedDomains: [] },
    autoSuggest: false, bannedPhones: [], unknowns: [], leads: [], indexLedger: [],
  };
}
