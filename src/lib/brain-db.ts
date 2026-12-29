import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { emptyBrain, type Brain } from "./catalog";
import { normalizeBrain } from "./brain-store";

/**
 * Real DB brain: catalog/knowledge/saved replies/delivery/offers/instructions
 * live in PostgreSQL, scoped by workspaceId. No demo fallback — an empty
 * workspace returns an empty brain and the UI shows honest empty states.
 * Extra fields without a dedicated column ride in `meta` JSON.
 */
const clone = (b: Brain): Brain => JSON.parse(JSON.stringify(b)) as Brain;
type Meta = Record<string, unknown>;
const meta = (v: unknown): Meta => (v && typeof v === "object" ? (v as Meta) : {});
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

export const primarySlug = () => process.env.CBOT_WORKSPACE_SLUG?.trim() || "cbot-shop";

// Perf: DB is in Singapore; every uncached load was 2 upserts + 9 queries.
// Cache per warm instance (brain 60s, workspace 5m), dedupe in-flight loads.
// saveBrain invalidates, so edits show immediately on that instance; other
// instances converge within 60s. Tenant isolation unchanged: key=workspaceId.
const BRAIN_TTL_MS = 60_000, WS_TTL_MS = 300_000;
const brainCache = new Map<string, { at: number; brain: Brain }>();
const brainInflight = new Map<string, Promise<Brain>>();
let wsCache: { at: number; slug: string; ws: { id: string; slug: string; name: string } } | null = null;
export function invalidateBrain(workspaceId?: string) {
  if (workspaceId) brainCache.delete(workspaceId); else brainCache.clear();
}

/** Env-configured shop workspace (Messenger Page + public shop/orders). */
export async function primaryWorkspace() {
  const db = prisma();
  if (!db) return null;
  const slug = primarySlug();
  if (wsCache && wsCache.slug === slug && Date.now() - wsCache.at < WS_TTL_MS) return wsCache.ws;
  const workspace = await db.workspace.upsert({
    where: { slug }, update: {},
    create: { slug, name: process.env.CBOT_WORKSPACE_NAME?.trim() || "cbot shop" },
  });
  await db.creditAccount.upsert({
    where: { workspaceId: workspace.id }, update: {},
    create: { workspaceId: workspace.id, balance: 50, trialEndsAt: new Date(Date.now() + 7 * 86400_000) },
  });
  wsCache = { at: Date.now(), slug, ws: workspace };
  return workspace;
}

export async function loadBrain(workspaceId: string): Promise<Brain> {
  const hit = brainCache.get(workspaceId);
  if (hit && Date.now() - hit.at < BRAIN_TTL_MS) return clone(hit.brain);
  const pending = brainInflight.get(workspaceId);
  if (pending) return clone(await pending);
  const load = loadBrainUncached(workspaceId)
    .then((brain) => { brainCache.set(workspaceId, { at: Date.now(), brain }); return brain; })
    .finally(() => brainInflight.delete(workspaceId));
  brainInflight.set(workspaceId, load);
  return clone(await load);
}

async function loadBrainUncached(workspaceId: string): Promise<Brain> {
  const db = prisma();
  if (!db) return clone(emptyBrain);
  const [workspace, categories, products, knowledge, saved, delivery, offers, instruction, shopConfig] =
    await Promise.all([
      db.workspace.findUnique({ where: { id: workspaceId } }),
      db.category.findMany({ where: { workspaceId }, orderBy: { name: "asc" } }),
      db.product.findMany({ where: { workspaceId }, include: { category: true }, orderBy: { name: "asc" } }),
      db.knowledgeEntry.findMany({ where: { workspaceId } }),
      db.savedReply.findMany({ where: { workspaceId } }),
      db.deliveryRule.findMany({ where: { workspaceId } }),
      db.offer.findMany({ where: { workspaceId } }),
      db.agentInstruction.findFirst({ where: { workspaceId, status: "published" }, orderBy: { version: "desc" } }),
      db.shopConfig.findUnique({ where: { workspaceId } }),
    ]);
  const brain: Brain = {
    categories: categories.map((c: { name: string }) => c.name),
    products: products.map((p: Record<string, unknown> & { category?: { name: string } | null }) => {
      const m = meta(p.meta);
      return {
        id: String(p.id), sku: String(p.sku), name: String(p.name),
        aliases: strs(m.aliases), category: p.category?.name ?? String(m.category ?? ""),
        priceBdt: Number(p.priceBdt), stock: Number(p.stock),
        variants: Array.isArray(p.variants) ? (p.variants as Brain["products"][number]["variants"]) : [],
        photoLabel: String(m.photoLabel ?? "PR"),
        imageUrl: typeof m.imageUrl === "string" ? m.imageUrl : undefined,
        description: typeof p.description === "string" ? p.description : undefined,
        slug: typeof m.slug === "string" ? m.slug : undefined,
        status: p.active === false ? "draft" as const : "live" as const,
        compareAtBdt: typeof m.compareAtBdt === "number" ? m.compareAtBdt : undefined,
      };
    }),
    knowledge: knowledge.map((k: Record<string, unknown>) => {
      const m = meta(k.meta);
      return { id: String(k.id), question: String(k.question), answer: String(k.answer),
        keywords: strs(m.keywords),
        source: (typeof m.source === "string" ? m.source : "faq") as Brain["knowledge"][number]["source"],
        sourceName: typeof m.sourceName === "string" ? m.sourceName : undefined };
    }),
    savedReplies: saved.map((s: Record<string, unknown>) => {
      const m = meta(s.meta);
      return { id: String(s.id), name: typeof m.name === "string" ? m.name : undefined,
        trigger: String(s.trigger), answer: String(s.answer),
        shortcut: typeof s.shortcut === "string" ? s.shortcut : undefined,
        scope: m.scope === "personal" ? "personal" as const : "shared" as const,
        triggerType: m.triggerType === "exact" ? "exact" as const : "keyword" as const,
        variables: (m.variables && typeof m.variables === "object" ? m.variables : {}) as Record<string, string>,
        productIds: strs(m.productIds), messages: strs(m.messages) };
    }),
    delivery: delivery.map((d: Record<string, unknown>) => {
      const m = meta(d.meta);
      return { id: String(d.id), zone: String(d.zone), aliases: strs(m.aliases),
        chargeBdt: Number(d.chargeBdt),
        freeAboveBdt: d.freeAboveBdt === null || d.freeAboveBdt === undefined ? null : Number(d.freeAboveBdt),
        eta: String(m.eta ?? "") };
    }),
    offers: offers.map((o: Record<string, unknown>) => {
      const m = meta(o.meta);
      return { id: String(o.id), code: String(o.code), maxDiscountBdt: Number(o.maxDiscountBdt),
        active: o.active !== false, allowedCodes: strs(m.allowedCodes) };
    }),
    instructions: instruction?.body ?? emptyBrain.instructions,
    instructionExamples: [],
    shop: { open: shopConfig?.open ?? true, slug: shopConfig?.slug ?? workspace?.slug ?? "",
      name: workspace?.name ?? "" },
    widget: { allowedDomains: [] }, autoSuggest: true,
    bannedPhones: [], unknowns: [], leads: [], indexLedger: [],
  };
  return brain;
}

export async function loadPrimaryBrain(): Promise<{ brain: Brain; workspaceId: string | null }> {
  const ws = await primaryWorkspace().catch(() => null);
  if (!ws) return { brain: clone(emptyBrain), workspaceId: null };
  return { brain: await loadBrain(ws.id), workspaceId: ws.id };
}

/** Replace workspace brain rows with the sanitized payload (ADMIN+ callers only). */
export async function saveBrain(workspaceId: string, raw: unknown): Promise<{ brain?: Brain; error?: string }> {
  const db = prisma();
  if (!db) return { error: "not_configured: DATABASE_URL is not set." };
  const brain = normalizeBrain(raw);
  if (!brain) return { error: "Invalid brain payload." };
  await db.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.product.deleteMany({ where: { workspaceId } });
    await tx.category.deleteMany({ where: { workspaceId } });
    const catIds = new Map<string, string>();
    for (const name of brain.categories) {
      const c = await tx.category.create({ data: { workspaceId, name } });
      catIds.set(name, c.id);
    }
    for (const p of brain.products) {
      await tx.product.create({ data: {
        ...( /^[a-z0-9_-]{8,60}$/i.test(p.id) ? { id: p.id } : {}),
        workspaceId, sku: p.sku, name: p.name, description: p.description ?? null,
        priceBdt: p.priceBdt, stock: p.stock, active: p.status !== "draft",
        categoryId: catIds.get(p.category) ?? null,
        variants: p.variants as unknown as object,
        meta: { aliases: p.aliases, category: p.category, photoLabel: p.photoLabel,
          imageUrl: p.imageUrl ?? null, slug: p.slug ?? null, compareAtBdt: p.compareAtBdt ?? null } as object,
      } });
    }
    await tx.knowledgeEntry.deleteMany({ where: { workspaceId } });
    for (const k of brain.knowledge)
      await tx.knowledgeEntry.create({ data: { workspaceId, question: k.question, answer: k.answer,
        meta: { keywords: k.keywords, source: k.source ?? "faq", sourceName: k.sourceName ?? null } as object } });
    await tx.savedReply.deleteMany({ where: { workspaceId } });
    for (const s of brain.savedReplies)
      await tx.savedReply.create({ data: { workspaceId, trigger: s.trigger, shortcut: s.shortcut ?? null,
        answer: s.answer, meta: { name: s.name ?? null, scope: s.scope ?? "shared",
          triggerType: s.triggerType ?? "keyword", variables: s.variables ?? {},
          productIds: s.productIds ?? [], messages: s.messages ?? [] } as object } });
    await tx.deliveryRule.deleteMany({ where: { workspaceId } });
    for (const d of brain.delivery)
      await tx.deliveryRule.create({ data: { workspaceId, zone: d.zone, chargeBdt: d.chargeBdt,
        freeAboveBdt: d.freeAboveBdt, meta: { aliases: d.aliases, eta: d.eta } as object } });
    await tx.offer.deleteMany({ where: { workspaceId } });
    for (const o of brain.offers)
      await tx.offer.create({ data: { workspaceId, code: o.code, maxDiscountBdt: o.maxDiscountBdt,
        active: o.active, meta: { allowedCodes: o.allowedCodes ?? [] } as object } });
    if (brain.shop?.name)
      await tx.workspace.update({ where: { id: workspaceId }, data: { name: brain.shop.name } });
    if (brain.instructions) {
      const last = await tx.agentInstruction.findFirst({ where: { workspaceId }, orderBy: { version: "desc" } });
      await tx.agentInstruction.create({ data: { workspaceId, version: (last?.version ?? 0) + 1,
        status: "published", body: brain.instructions, disclosure: "AI assistant", publishedAt: new Date() } });
    }
  });
  invalidateBrain(workspaceId);
  return { brain: await loadBrain(workspaceId) };
}
