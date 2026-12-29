// Phase 8 platform: public API, webhooks, MCP, audit, team/call desk,
// inventory depth. Keys are
// stored only as SHA-256 hashes. Nothing real is sent without env gates.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { fixtureBrain } from "./catalog";
import { fixtureGrowth } from "./growth";
import { canCall, completeCallTask, createCallTask, type CallOutcome, type CallTask } from "./gaps";
import { captureStockNotify, cogsBdt, stockValueAtCost, type StockNotify } from "./complete";

export const API_RATE_LIMIT = 300; // requests / minute / key
export const API_VERSION = "v1";
let seq = 9000;
const id = (p: string) => `${p}${++seq}`;
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const safeEq = (a: string, b: string) => {
  const ba = Buffer.from(a), bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
};

export type KeyMode = "test" | "live";
export type ApiKeyRecord = {
  id: string; mode: KeyMode; prefix: string; last4: string; hash: string;
  scopes: string[]; workspaceId: string; createdAt: number; lastUsedAt?: number; revokedAt?: number;
};
export type AuditEntry = { id: string; at: number; actor: string; action: string; target: string; detail: string; prevHash: string; hash: string };
export type WebhookEndpoint = { id: string; url: string; events: string[]; secretHash: string; createdAt: number; active: boolean };
export type WebhookDelivery = {
  id: string; endpointId: string; event: string; status: "blocked-not-enabled" | "delivered" | "failed";
  attempts: { at: number; status?: number; error?: string }[]; signature: string; createdAt: number;
};
export type TeamMember = { id: string; name: string; role: string; group: string; onDuty: boolean };
export type CallLog = { id: string; from: string; status: "demo-ringing" | "demo-answered" | "demo-missed" | "blocked-not-connected"; note: string; at: number; transcript?: string };

export type Supplier = { id: string; name: string; phone?: string };
export type Purchase = { id: string; supplierId: string; productId: string; qty: number; unitCostBdt: number; totalBdt: number; place: string; at: number };
export type Expense = { id: string; label: string; amountBdt: number; at: number };
export type StockLevel = { productId: string; place: string; qty: number; reorderAt: number };

export type PlatformStore = {
  keys: ApiKeyRecord[];
  products: { id: string; sku: string; name: string; priceBdt: number; stock: number; category: string; mode: KeyMode }[];
  orders: { id: string; customer: string; phone?: string; totalBdt: number; status: string; items: unknown; mode: KeyMode; at: number; demo: true }[];
  customers: { id: string; name: string; phone?: string; totalOrders: number; mode: KeyMode }[];
  conversations: { id: string; customer: string; channel: string; mode: "ai" | "human"; status: string; keyMode: KeyMode }[];
  leads: { id: string; name: string; phone: string; interest: string; status: string; mode: KeyMode; at: number }[];
  bookings: { id: string; customer: string; phone: string; service: string; date: string; time: string; status: string; mode: KeyMode; at: number }[];
  idempotency: Record<string, { bodyHash: string; status: number; body: unknown }>;
  rate: Record<string, { windowStart: number; count: number }>;
  audit: AuditEntry[];
  webhookEndpoints: WebhookEndpoint[];
  webhookDeliveries: WebhookDelivery[];
  team: TeamMember[];
  calls: CallLog[];
  suppliers: Supplier[]; purchases: Purchase[]; expenses: Expense[]; places: string[]; stockLevels: StockLevel[];
  callTasks: CallTask[]; stockNotifies: StockNotify[];
};

/** Runtime store: empty until real workspace data is loaded. No demo rows. */
export function createPlatformStore(now = Date.now()): PlatformStore {
  void now;
  return { keys: [], products: [], orders: [], customers: [], conversations: [], leads: [], bookings: [],
    idempotency: {}, rate: {}, audit: [], webhookEndpoints: [], webhookDeliveries: [], team: [], calls: [],
    suppliers: [], purchases: [], expenses: [], places: [], stockLevels: [], callTasks: [], stockNotifies: [] };
}

/** Test fixture only — never used as runtime/app data. */
export function fixturePlatformStore(now = Date.now()): PlatformStore {
  const growth = fixtureGrowth(now);
  return {
    keys: [],
    products: fixtureBrain.products.map((p) => ({ id: p.id, sku: p.sku, name: p.name, priceBdt: p.priceBdt, stock: p.stock, category: p.category, mode: "test" as const })),
    orders: [{ id: "ORD-DEMO-1", customer: "Fatema (demo)", phone: "01700000002", totalBdt: 1510, status: "shipped", items: [{ sku: "DEMO-001", qty: 1 }], mode: "test", at: now - 3600_000, demo: true }],
    customers: growth.customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone, totalOrders: c.totalOrders, mode: "test" as const })),
    conversations: [
      { id: "conv-demo-1", customer: "Rahim (demo)", channel: "messenger-simulated", mode: "ai", status: "open", keyMode: "test" },
      { id: "conv-demo-2", customer: "Fatema (demo)", channel: "website-widget", mode: "human", status: "needs-you", keyMode: "test" },
    ],
    leads: growth.leads.map((l) => ({ ...l, mode: "test" as const })),
    bookings: growth.bookings.map((b) => ({ ...b, mode: "test" as const })),
    idempotency: {}, rate: {}, audit: [], webhookEndpoints: [], webhookDeliveries: [],
    team: [
      { id: "tm1", name: "Demo Owner", role: "owner", group: "Sales", onDuty: true },
      { id: "tm2", name: "Demo Agent A", role: "agent", group: "Sales", onDuty: true },
      { id: "tm3", name: "Demo Agent B", role: "agent", group: "Support", onDuty: false },
      { id: "tm4", name: "Demo Viewer", role: "viewer", group: "Support", onDuty: false },
    ],
    calls: [{ id: "CALL-DEMO-1", from: "01700000009 (demo)", status: "demo-missed", note: "Demo call log only — no phone provider connected.", at: now - 7200_000 }],
    suppliers: [{ id: "sup1", name: "Demo Supplier Dhaka", phone: "01700000010" }],
    purchases: [], expenses: [{ id: "exp1", label: "Demo packaging", amountBdt: 300, at: now - 86400_000 }],
    places: ["Main shop", "Warehouse"],
    callTasks: [], stockNotifies: [],
    stockLevels: fixtureBrain.products.flatMap((p) => [
      { productId: p.id, place: "Main shop", qty: p.stock, reorderAt: 5 },
      { productId: p.id, place: "Warehouse", qty: 0, reorderAt: 0 },
    ]),
  };
}

export function audit(store: PlatformStore, actor: string, action: string, target: string, detail: string, now = Date.now()): AuditEntry {
  const prevHash = store.audit[0]?.hash ?? "genesis";
  const base = { id: id("AUD-"), at: now, actor, action, target, detail, prevHash };
  const entry = { ...base, hash: sha256(JSON.stringify(base)) };
  store.audit = [entry, ...store.audit].slice(0, 500);
  return entry;
}
export function verifyAuditChain(entries: AuditEntry[]): boolean {
  // entries newest-first; each prevHash must equal the next entry's hash
  for (let i = 0; i < entries.length; i++) {
    const { hash, ...base } = entries[i];
    if (sha256(JSON.stringify(base)) !== hash) return false;
    const expectedPrev = entries[i + 1]?.hash ?? "genesis";
    if (entries.length > 1 && i < entries.length - 1 && entries[i].prevHash !== expectedPrev) return false;
  }
  return true;
}

export function createApiKey(store: PlatformStore, mode: KeyMode, scopes = ["read", "write"], now = Date.now(), env: Record<string, string | undefined> = process.env) {
  if (mode === "live" && env.PLATFORM_LIVE_KEYS_ENABLED !== "true")
    return { error: "Live keys are disabled until real auth/DB is connected (PLATFORM_LIVE_KEYS_ENABLED). Test keys only in demo.", status: 403 as const };
  const secret = randomBytes(24).toString("base64url");
  const plain = `ak_${mode}_${secret}`;
  const record: ApiKeyRecord = {
    id: id("key_"), mode, prefix: `ak_${mode}_`, last4: plain.slice(-4), hash: sha256(plain),
    scopes, workspaceId: "demo-workspace", createdAt: now,
  };
  store.keys = [record, ...store.keys];
  audit(store, "demo-owner", "api_key.created", record.id, `${mode} key …${record.last4} scopes=${scopes.join(",")}`, now);
  return { plain, record: publicKey(record), status: 201 as const };
}
export const publicKey = (k: ApiKeyRecord) => ({
  id: k.id, mode: k.mode, prefix: k.prefix, last4: k.last4, scopes: k.scopes,
  workspaceId: k.workspaceId, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt ?? null, revoked: Boolean(k.revokedAt),
});
export function revokeApiKey(store: PlatformStore, keyId: string, now = Date.now()) {
  const k = store.keys.find((x) => x.id === keyId);
  if (!k) return { error: "Key not found.", status: 404 as const };
  k.revokedAt = now;
  audit(store, "demo-owner", "api_key.revoked", k.id, `${k.mode} key …${k.last4}`, now);
  return { key: publicKey(k), status: 200 as const };
}

export function authenticate(store: PlatformStore, authorization: string | null, now = Date.now()):
  { key: ApiKeyRecord; status: 200 } | { error: string; status: 401 } {
  const m = /^Bearer\s+(ak_(test|live)_[A-Za-z0-9_-]+)$/.exec(authorization ?? "");
  if (!m) return { error: "Missing or malformed Bearer API key (ak_test_… / ak_live_…).", status: 401 };
  const hash = sha256(m[1]);
  const key = store.keys.find((k) => safeEq(k.hash, hash));
  if (!key || key.revokedAt) return { error: "Invalid or revoked API key.", status: 401 };
  key.lastUsedAt = now;
  return { key, status: 200 };
}

export function checkRateLimit(store: PlatformStore, keyId: string, now = Date.now(), limit = API_RATE_LIMIT) {
  const windowStart = Math.floor(now / 60_000) * 60_000;
  const cur = store.rate[keyId];
  if (!cur || cur.windowStart !== windowStart) store.rate[keyId] = { windowStart, count: 1 };
  else cur.count += 1;
  const count = store.rate[keyId].count;
  return { allowed: count <= limit, limit, remaining: Math.max(0, limit - count), resetAt: windowStart + 60_000 };
}

export function paginate<T>(items: T[], query: URLSearchParams) {
  const rawLimit = Number(query.get("limit") ?? 20);
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 20;
  let offset = 0;
  const cursor = query.get("cursor");
  if (cursor) {
    try { offset = Math.max(0, Number(Buffer.from(cursor, "base64url").toString()) || 0); } catch { offset = 0; }
  }
  const page = items.slice(offset, offset + limit);
  const nextOffset = offset + limit;
  return {
    data: page,
    pagination: { limit, total: items.length, nextCursor: nextOffset < items.length ? Buffer.from(String(nextOffset)).toString("base64url") : null },
  };
}

const str = (v: unknown, max = 200) => typeof v === "string" ? v.trim().slice(0, max) : "";
const bdPhone = (v: string) => /^01[3-9]\d{8}$/.test(v.replace(/[\s-]/g, ""));
export type ApiResult = { status: number; body: unknown; headers?: Record<string, string> };
const err = (status: number, error: string): ApiResult => ({ status, body: { error } });

/** Pure public-API handler. Routes are thin wrappers around this. */
export function handleApi(store: PlatformStore, method: string, segments: string[], query: URLSearchParams,
  headers: { authorization: string | null; idempotencyKey?: string | null },
  body: Record<string, unknown> = {}, now = Date.now(), rateLimit = API_RATE_LIMIT): ApiResult {
  const auth = authenticate(store, headers.authorization, now);
  if ("error" in auth) return err(auth.status, auth.error);
  const rate = checkRateLimit(store, auth.key.id, now, rateLimit);
  const rateHeaders = { "X-RateLimit-Limit": String(rate.limit), "X-RateLimit-Remaining": String(rate.remaining), "X-RateLimit-Reset": String(Math.floor(rate.resetAt / 1000)) };
  if (!rate.allowed) return { status: 429, body: { error: `Rate limit exceeded (${rate.limit}/min/key).` }, headers: rateHeaders };
  const mode = auth.key.mode;
  const needWrite = method !== "GET";
  if (needWrite && !auth.key.scopes.includes("write")) return { ...err(403, "API key lacks write scope."), headers: rateHeaders };
  const [resource, resourceId, action] = segments;
  const done = (status: number, payload: unknown): ApiResult => ({ status, body: payload, headers: rateHeaders });

  const idempotent = (create: () => ApiResult): ApiResult => {
    const key = headers.idempotencyKey;
    if (!key) return create();
    if (key.length > 128) return err(400, "Idempotency-Key too long (max 128).");
    const scoped = `${auth.key.id}:${method}:${segments.join("/")}:${key}`;
    const bodyHash = sha256(JSON.stringify(body));
    const prior = store.idempotency[scoped];
    if (prior) {
      if (prior.bodyHash !== bodyHash) return err(409, "Idempotency-Key already used with a different body.");
      return done(prior.status, { ...(prior.body as object), idempotentReplay: true });
    }
    const result = create();
    if (result.status < 300) store.idempotency[scoped] = { bodyHash, status: result.status, body: result.body };
    return result;
  };

  if (method === "GET" && resource === "me" && !resourceId)
    return done(200, { workspaceId: auth.key.workspaceId, mode, scopes: auth.key.scopes, demo: true, note: "Demo store until DB/auth phase. No real customer data." });

  if (resource === "products") {
    if (method === "GET" && !resourceId) return done(200, paginate(store.products.filter((p) => p.mode === mode), query));
    if (method === "GET" && resourceId) {
      const p = store.products.find((x) => x.id === resourceId && x.mode === mode);
      return p ? done(200, p) : err(404, "Product not found.");
    }
    if (method === "POST" && !resourceId) return idempotent(() => {
      const name = str(body.name, 120), sku = str(body.sku, 40);
      const priceBdt = Number(body.priceBdt);
      if (!name || !sku) return err(400, "name and sku required.");
      if (!Number.isInteger(priceBdt) || priceBdt < 0 || priceBdt > 10_000_000) return err(400, "priceBdt must be an integer 0–10000000.");
      if (store.products.some((p) => p.sku === sku && p.mode === mode)) return err(409, "SKU already exists in this mode.");
      const product = { id: id("p"), sku, name, priceBdt, stock: Math.max(0, Math.floor(Number(body.stock ?? 0)) || 0), category: str(body.category, 60) || "General", mode };
      store.products = [product, ...store.products];
      audit(store, auth.key.id, "product.created", product.id, sku, now);
      emitWebhook(store, "product.created", product, now);
      return done(201, product);
    });
  }

  if (resource === "orders") {
    if (method === "GET" && !resourceId) return done(200, paginate(store.orders.filter((o) => o.mode === mode), query));
    if (method === "GET" && resourceId) {
      const o = store.orders.find((x) => x.id === resourceId && x.mode === mode);
      return o ? done(200, o) : err(404, "Order not found.");
    }
    if (method === "POST" && !resourceId) return idempotent(() => {
      const customer = str(body.customer, 120);
      const totalBdt = Number(body.totalBdt);
      if (!customer) return err(400, "customer required.");
      if (body.phone !== undefined && !bdPhone(str(body.phone, 20))) return err(400, "phone must be a valid BD mobile (01XXXXXXXXX).");
      if (!Number.isInteger(totalBdt) || totalBdt < 0) return err(400, "totalBdt must be a non-negative integer. Totals are computed by cbot checkout in production; API demo records the supplied total.");
      const order = { id: id("ORD-API-"), customer, phone: str(body.phone, 20) || undefined, totalBdt, status: "pending-confirmation", items: body.items ?? [], mode, at: now, demo: true as const };
      store.orders = [order, ...store.orders];
      audit(store, auth.key.id, "order.created", order.id, `${customer} ৳${totalBdt}`, now);
      emitWebhook(store, "order.created", order, now);
      return done(201, order);
    });
  }

  if (resource === "customers" && method === "GET" && !resourceId)
    return done(200, paginate(store.customers.filter((c) => c.mode === mode), query));

  if (resource === "conversations") {
    if (method === "GET" && !resourceId) return done(200, paginate(store.conversations.filter((c) => c.keyMode === mode), query));
    if (method === "POST" && resourceId && action === "mode") {
      const conv = store.conversations.find((c) => c.id === resourceId && c.keyMode === mode);
      if (!conv) return err(404, "Conversation not found.");
      if (body.mode !== "ai" && body.mode !== "human") return err(400, "mode must be ai or human.");
      conv.mode = body.mode;
      audit(store, auth.key.id, "conversation.mode", conv.id, body.mode, now);
      emitWebhook(store, "conversation.mode_changed", conv, now);
      return done(200, conv);
    }
  }

  if (resource === "leads") {
    if (method === "GET" && !resourceId) return done(200, paginate(store.leads.filter((l) => l.mode === mode), query));
    if (method === "POST" && !resourceId) return idempotent(() => {
      const name = str(body.name, 120), phone = str(body.phone, 20), interest = str(body.interest, 200);
      if (!name || !interest) return err(400, "name and interest required.");
      if (!bdPhone(phone)) return err(400, "phone must be a valid BD mobile (01XXXXXXXXX).");
      const lead = { id: id("LD-API-"), name, phone, interest, status: "new", mode, at: now };
      store.leads = [lead, ...store.leads];
      audit(store, auth.key.id, "lead.created", lead.id, interest, now);
      emitWebhook(store, "lead.created", lead, now);
      return done(201, lead);
    });
  }

  if (resource === "bookings") {
    if (method === "GET" && !resourceId) return done(200, paginate(store.bookings.filter((b) => b.mode === mode), query));
    if (method === "POST" && !resourceId) return idempotent(() => {
      const customer = str(body.customer, 120), phone = str(body.phone, 20), service = str(body.service, 120);
      const date = str(body.date, 10), time = str(body.time, 5);
      if (!customer || !service) return err(400, "customer and service required.");
      if (!bdPhone(phone)) return err(400, "phone must be a valid BD mobile (01XXXXXXXXX).");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return err(400, "date YYYY-MM-DD and time HH:MM required.");
      const booking = { id: id("BK-API-"), customer, phone, service, date, time, status: "pending", mode, at: now };
      store.bookings = [booking, ...store.bookings];
      audit(store, auth.key.id, "booking.created", booking.id, service, now);
      emitWebhook(store, "booking.created", booking, now);
      return done(201, booking);
    });
  }

  if (resource === "inventory") {
    if (method === "GET" && !resourceId) return done(200, inventorySummary(store));
    if (method === "POST" && resourceId === "purchases") return idempotent(() => {
      const r = addPurchase(store, { supplierId: str(body.supplierId, 60), productId: str(body.productId, 60),
        qty: Number(body.qty), unitCostBdt: Number(body.unitCostBdt), place: str(body.place, 60) }, now);
      return "error" in r && r.error ? err(400, r.error) : done(201, r);
    });
    if (method === "POST" && resourceId === "transfer") {
      const r = transferStock(store, str(body.productId, 60), str(body.from, 60), str(body.to, 60), Math.floor(Number(body.qty)));
      if ("error" in r && r.error) return err(400, r.error);
      audit(store, auth.key.id, "inventory.transfer", str(body.productId, 60), `${str(body.from,60)}→${str(body.to,60)} x${Math.floor(Number(body.qty))}`, now);
      return done(200, r);
    }
    if (method === "POST" && resourceId === "stock-notify") {
      const r = captureStockNotify(store.stockNotifies, { productId: str(body.productId, 60), phone: str(body.phone, 20) }, now);
      if (!r.ok) return err(400, r.error ?? "invalid stock-notify");
      store.stockNotifies = r.list;
      return done(201, { captured: true, deduped: r.deduped, note: "Notify capture only; sending is gated." });
    }
  }
  if (resource === "call-tasks") {
    if (method === "GET" && !resourceId) return done(200, paginate(store.callTasks, query));
    if (method === "POST" && !resourceId) return idempotent(() => {
      const r = createCallTaskInStore(store, { customer: str(body.customer, 120), phone: str(body.phone, 20),
        reason: (["order-confirm","callback","follow-up"].includes(str(body.reason,20)) ? str(body.reason,20) : "follow-up") as CallTask["reason"],
        assignedTo: str(body.assignedTo, 60) || undefined }, now);
      return r.ok ? done(201, r) : err(400, r.error ?? "invalid call task");
    });
    if (method === "POST" && resourceId && action === "outcome") {
      const r = recordCallOutcome(store, resourceId, str(body.outcome, 30) as CallOutcome, str(body.note, 300), now);
      return r.ok ? done(200, r) : err(400, r.error ?? "outcome failed");
    }
  }

  return err(404, "Unknown /api/v1 route. See /api/v1/openapi.json.");
}

// ---------- Webhooks ----------
export const WEBHOOK_EVENTS = ["order.created", "lead.created", "booking.created", "product.created", "conversation.mode_changed", "test.ping"];
export function createWebhookEndpoint(store: PlatformStore, url: string, events: string[], now = Date.now()) {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return { error: "Valid URL required.", status: 400 as const }; }
  const local = ["localhost", "127.0.0.1"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !local) return { error: "Webhook URL must be https (http only for localhost).", status: 400 as const };
  const chosen = events.filter((e) => WEBHOOK_EVENTS.includes(e));
  if (!chosen.length) return { error: `Choose at least one event: ${WEBHOOK_EVENTS.join(", ")}`, status: 400 as const };
  const secret = `whsec_${randomBytes(24).toString("base64url")}`;
  const endpoint: WebhookEndpoint = { id: id("wh_"), url, events: chosen, secretHash: sha256(secret), createdAt: now, active: true };
  // Demo store keeps only the hash for verification display; signing secret
  // is returned once. Delivery signing in demo uses the hash-derived key
  // documented in docs/phase-8.md; production stores secret encrypted.
  store.webhookEndpoints = [endpoint, ...store.webhookEndpoints];
  audit(store, "demo-owner", "webhook.created", endpoint.id, url, now);
  return { endpoint: { id: endpoint.id, url, events: chosen, active: true }, secret, status: 201 as const };
}
export const signWebhook = (secret: string, timestamp: number, payload: string) =>
  `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex")}`;
export function verifyWebhookSignature(secret: string, header: string, payload: string, now = Date.now(), toleranceMs = 5 * 60_000) {
  const m = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(header);
  if (!m) return false;
  const ts = Number(m[1]);
  if (Math.abs(now - ts) > toleranceMs) return false;
  return safeEq(signWebhook(secret, ts, payload), header);
}
/** Queue a delivery record. Actual HTTP delivery is env-gated. */
export function emitWebhook(store: PlatformStore, event: string, data: unknown, now = Date.now()) {
  const payload = JSON.stringify({ event, at: new Date(now).toISOString(), data });
  const deliveries = store.webhookEndpoints.filter((e) => e.active && e.events.includes(event)).map((e) => {
    const d: WebhookDelivery = {
      id: id("whd_"), endpointId: e.id, event, status: "blocked-not-enabled",
      attempts: [], signature: signWebhook(e.secretHash, now, payload), createdAt: now,
    };
    return d;
  });
  store.webhookDeliveries = [...deliveries, ...store.webhookDeliveries].slice(0, 200);
  return deliveries;
}
export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) =>
  Promise<{ ok: boolean; status: number }>;
export async function deliverWebhook(store: PlatformStore, deliveryId: string, payload: string,
  env: Record<string, string | undefined> = process.env, fetchFn: FetchFn = fetch as unknown as FetchFn, now = Date.now()) {
  const delivery = store.webhookDeliveries.find((d) => d.id === deliveryId);
  if (!delivery) return { error: "Delivery not found.", status: 404 as const };
  if (env.WEBHOOK_DELIVERY_ENABLED !== "true") {
    delivery.status = "blocked-not-enabled";
    return { delivery, status: 503 as const, error: "Webhook delivery disabled (WEBHOOK_DELIVERY_ENABLED). Nothing sent." };
  }
  const endpoint = store.webhookEndpoints.find((e) => e.id === delivery.endpointId);
  if (!endpoint) return { error: "Endpoint gone.", status: 404 as const };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetchFn(endpoint.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Cbot-Signature": signWebhook(endpoint.secretHash, now, payload), "X-Cbot-Event": delivery.event },
        body: payload,
      });
      delivery.attempts.push({ at: now + attempt, status: res.status });
      if (res.ok) { delivery.status = "delivered"; audit(store, "system", "webhook.delivered", delivery.id, delivery.event, now); return { delivery, status: 200 as const }; }
    } catch (e) {
      delivery.attempts.push({ at: now + attempt, error: e instanceof Error ? e.message.slice(0, 120) : "fetch failed" });
    }
  }
  delivery.status = "failed";
  audit(store, "system", "webhook.failed", delivery.id, delivery.event, now);
  return { delivery, status: 502 as const, error: "Delivery failed after 3 attempts (retry log saved)." };
}

// ---------- MCP ----------
export const MCP_TOOLS = [
  { name: "list_products", description: "List catalog products (demo store)", inputSchema: { type: "object", properties: { limit: { type: "number" } } } },
  { name: "get_order", description: "Get one order by id", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "list_leads", description: "List recent leads", inputSchema: { type: "object", properties: {} } },
  { name: "set_conversation_mode", description: "Set conversation mode ai/human", inputSchema: { type: "object", properties: { id: { type: "string" }, mode: { type: "string", enum: ["ai", "human"] } }, required: ["id", "mode"] } },
];
export function handleMcp(store: PlatformStore, authorization: string | null, rpc: Record<string, unknown>, now = Date.now()): ApiResult {
  const auth = authenticate(store, authorization, now);
  if ("error" in auth) return err(auth.status, auth.error);
  const rate = checkRateLimit(store, auth.key.id, now);
  if (!rate.allowed) return err(429, "Rate limit exceeded (300/min/key).");
  const method = str(rpc.method, 80);
  const rpcId = rpc.id ?? null;
  const reply = (result: unknown): ApiResult => ({ status: 200, body: { jsonrpc: "2.0", id: rpcId, result } });
  const rpcErr = (code: number, message: string): ApiResult => ({ status: 200, body: { jsonrpc: "2.0", id: rpcId, error: { code, message } } });
  if (method === "initialize") return reply({ protocolVersion: "2024-11-05", serverInfo: { name: "cbot", version: "0.8.0-demo" }, capabilities: { tools: {} } });
  if (method === "tools/list") return reply({ tools: MCP_TOOLS });
  if (method === "tools/call") {
    const params = (rpc.params ?? {}) as { name?: string; arguments?: Record<string, unknown> };
    const args = params.arguments ?? {};
    const mode = auth.key.mode;
    const text = (v: unknown) => reply({ content: [{ type: "text", text: JSON.stringify(v) }] });
    if (params.name === "list_products") return text(store.products.filter((p) => p.mode === mode).slice(0, Math.min(100, Number(args.limit ?? 20) || 20)));
    if (params.name === "get_order") {
      const o = store.orders.find((x) => x.id === str(args.id, 80) && x.mode === mode);
      return o ? text(o) : rpcErr(-32602, "Order not found.");
    }
    if (params.name === "list_leads") return text(store.leads.filter((l) => l.mode === mode).slice(0, 20));
    if (params.name === "set_conversation_mode") {
      if (!auth.key.scopes.includes("write")) return rpcErr(-32602, "Key lacks write scope.");
      const conv = store.conversations.find((c) => c.id === str(args.id, 80) && c.keyMode === mode);
      if (!conv) return rpcErr(-32602, "Conversation not found.");
      if (args.mode !== "ai" && args.mode !== "human") return rpcErr(-32602, "mode must be ai or human.");
      conv.mode = args.mode;
      audit(store, auth.key.id, "mcp.conversation.mode", conv.id, args.mode, now);
      return text(conv);
    }
    return rpcErr(-32601, `Unknown tool: ${str(params.name, 80)}`);
  }
  return rpcErr(-32601, `Unknown MCP method: ${method}`);
}

// ---------- Team / call desk ----------
export function toggleOnDuty(store: PlatformStore, memberId: string, now = Date.now()) {
  const m = store.team.find((x) => x.id === memberId);
  if (!m) return { error: "Member not found.", status: 404 as const };
  m.onDuty = !m.onDuty;
  audit(store, "demo-owner", "team.on_duty", m.id, `${m.name} onDuty=${m.onDuty}`, now);
  return { member: m, status: 200 as const };
}
export const onDutyAgents = (store: PlatformStore, group?: string) =>
  store.team.filter((m) => m.onDuty && m.role !== "viewer" && (!group || m.group === group));
/** Unified telephony env: TELEPHONY_* (legacy CALL_* read as deprecated fallback). */
export function callConfig(env: Record<string, string | undefined> = process.env) {
  const apiKey = env.TELEPHONY_API_KEY || env.CALL_PROVIDER_API_KEY;
  const fromNumber = env.TELEPHONY_FROM_NUMBER || env.CALL_FROM_NUMBER;
  return {
    configured: Boolean(apiKey && fromNumber),
    provider: env.TELEPHONY_PROVIDER || env.CALL_PROVIDER_NAME || null,
    fromNumber: fromNumber ?? null,
    apiUrl: env.TELEPHONY_API_URL || env.CALL_PROVIDER_API_URL || null,
    envNames: ["TELEPHONY_PROVIDER", "TELEPHONY_API_KEY", "TELEPHONY_FROM_NUMBER"],
  };
}
export function createCallTaskInStore(store: PlatformStore,
  input: Parameters<typeof createCallTask>[0], now = Date.now()) {
  const r = createCallTask(input, now);
  if (!r.ok) return r;
  store.callTasks = [r.task, ...store.callTasks];
  audit(store, "demo-owner", "call_task.created", r.task.id, `${r.task.reason} ${r.task.phone}`, now);
  return r;
}
/** Record a call outcome on the task + call log (no provider call is faked). */
export function recordCallOutcome(store: PlatformStore, taskId: string, outcome: CallOutcome,
  note = "", now = Date.now()) {
  const r = completeCallTask(store.callTasks, taskId, outcome, { note, now });
  if (!r.ok) return r;
  store.callTasks = r.tasks;
  const log: CallLog = { id: id("CALL-"), from: r.task.phone,
    status: outcome === "answered" || outcome === "order-confirmed" ? "demo-answered" : "demo-missed",
    note: `Outcome recorded: ${outcome}${note ? ` — ${note.slice(0, 160)}` : ""}`, at: now };
  store.calls = [log, ...store.calls];
  audit(store, "demo-owner", "call.outcome", taskId, outcome, now);
  return { ...r, log };
}
export async function startCall(store: PlatformStore, to: string, env: Record<string, string | undefined> = process.env,
  fetchFn: FetchFn = fetch as unknown as FetchFn, now = Date.now(),
  actor?: { id?: string; role: string; onDuty: boolean }) {
  if (!bdPhone(to)) return { error: "Valid BD mobile required.", status: 400 as const };
  // canCall + on-duty guard: explicit actor, else first eligible on-duty member.
  const caller = actor ?? store.team.find((m) => canCall(m.role, m.onDuty));
  if (!caller || !canCall(caller.role, caller.onDuty))
    return { error: "Caller must be on duty with a calling role (owner/admin/caller/agent). No call placed.", status: 403 as const };
  const cfg = callConfig(env);
  if (!cfg.configured) {
    const log: CallLog = { id: id("CALL-"), from: to, status: "blocked-not-connected", note: "Telephony not connected — no call placed. Set TELEPHONY_PROVIDER + TELEPHONY_API_KEY + TELEPHONY_FROM_NUMBER (owner-only).", at: now };
    store.calls = [log, ...store.calls];
    return { call: log, status: 503 as const, error: "not_configured" };
  }
  const res = await fetchFn(cfg.apiUrl ?? "https://api.example.invalid/calls", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TELEPHONY_API_KEY || env.CALL_PROVIDER_API_KEY}` },
    body: JSON.stringify({ from: cfg.fromNumber, to }),
  });
  const log: CallLog = { id: id("CALL-"), from: to, status: res.ok ? "demo-ringing" : "demo-missed", note: `Provider responded ${res.status}.`, at: now };
  store.calls = [log, ...store.calls];
  audit(store, "system", "call.start", log.id, to, now);
  return { call: log, status: res.ok ? 201 as const : 502 as const };
}

// ---------- Inventory depth ----------
export function addPurchase(store: PlatformStore, input: { supplierId: string; productId: string; qty: number; unitCostBdt: number; place: string }, now = Date.now()) {
  if (!store.suppliers.some((s) => s.id === input.supplierId)) return { error: "Supplier not found." };
  if (!store.products.some((p) => p.id === input.productId)) return { error: "Product not found." };
  if (!store.places.includes(input.place)) return { error: "Unknown place." };
  const qty = Math.floor(input.qty), unit = Math.floor(input.unitCostBdt);
  if (!(qty > 0) || !(unit >= 0)) return { error: "qty > 0 and unitCostBdt ≥ 0 required." };
  const purchase: Purchase = { id: id("PUR-"), supplierId: input.supplierId, productId: input.productId, qty, unitCostBdt: unit, totalBdt: qty * unit, place: input.place, at: now };
  store.purchases = [purchase, ...store.purchases];
  const level = store.stockLevels.find((s) => s.productId === input.productId && s.place === input.place);
  if (level) level.qty += qty; else store.stockLevels.push({ productId: input.productId, place: input.place, qty, reorderAt: 5 });
  const product = store.products.find((p) => p.id === input.productId)!;
  product.stock = store.stockLevels.filter((s) => s.productId === input.productId).reduce((a, s) => a + s.qty, 0);
  audit(store, "demo-owner", "inventory.purchase", purchase.id, `${input.productId} x${qty} @৳${unit}`, now);
  return { purchase };
}
export function transferStock(store: PlatformStore, productId: string, from: string, to: string, qty: number) {
  const src = store.stockLevels.find((s) => s.productId === productId && s.place === from);
  const dst = store.stockLevels.find((s) => s.productId === productId && s.place === to);
  if (!src || !dst) return { error: "Stock level not found for that place." };
  if (!(qty > 0) || src.qty < qty) return { error: "Not enough stock at source place." };
  src.qty -= qty; dst.qty += qty;
  return { from: src, to: dst };
}
export function inventorySummary(store: PlatformStore) {
  const revenueBdt = store.orders.filter((o) => o.status !== "cancelled").reduce((a, o) => a + o.totalBdt, 0);
  const purchaseCostBdt = store.purchases.reduce((a, p) => a + p.totalBdt, 0);
  const expenseBdt = store.expenses.reduce((a, e) => a + e.amountBdt, 0);
  const stockValueAtPriceBdt = store.stockLevels.reduce((a, s) => {
    const p = store.products.find((x) => x.id === s.productId);
    return a + (p ? p.priceBdt * s.qty : 0);
  }, 0);
  // Weighted-average unit cost from purchases; unknown cost is flagged, never invented.
  const costAgg = new Map<string, { qty: number; total: number }>();
  for (const pu of store.purchases) { const a = costAgg.get(pu.productId) ?? { qty: 0, total: 0 };
    a.qty += pu.qty; a.total += pu.totalBdt; costAgg.set(pu.productId, a); }
  const unitCostByProduct: Record<string, number | undefined> = Object.fromEntries(
    [...costAgg].map(([pid, a]) => [pid, a.qty ? Math.round(a.total / a.qty) : undefined]));
  const atCost = stockValueAtCost(store.stockLevels, unitCostByProduct);
  const stockValueBdt = atCost.valueBdt;
  const soldLines = store.orders.filter((o) => o.status !== "cancelled").flatMap((o) =>
    Array.isArray(o.items) ? (o.items as { sku?: string; productId?: string; qty?: number }[]).map((it) => ({
      productId: it.productId ?? store.products.find((p) => p.sku === it.sku)?.id ?? "", qty: Number(it.qty ?? 0) })) : []);
  const cogs = cogsBdt(soldLines, unitCostByProduct);
  const lowStock = store.stockLevels.filter((s) => s.reorderAt > 0 && s.qty <= s.reorderAt);
  return {
    revenueBdt, purchaseCostBdt, expenseBdt,
    grossProfitBdt: revenueBdt - purchaseCostBdt,
    netDemoBdt: revenueBdt - purchaseCostBdt - expenseBdt,
    stockValueBdt, stockValueAtPriceBdt, stockCostedQty: atCost.costedQty, stockUncostedQty: atCost.uncostedQty,
    cogsBdt: cogs.cogsBdt, cogsComplete: cogs.complete, cogsUncostedQty: cogs.uncostedQty,
    grossByCogsBdt: revenueBdt - cogs.cogsBdt,
    lowStock, demo: true,
    note: "Stock value is at weighted-average purchase cost; products with no purchase record are uncosted (flagged), never priced as cost. COGS uses the same unit costs.",
  };
}

// ---------- OpenAPI + security ----------
export const openApiSpec = {
  openapi: "3.1.0",
  info: { title: "cbot API", version: "1.0.0-demo", description: "Clean-room cbot public API. Bearer ak_test_/ak_live_ keys, 300 req/min/key, idempotency on POST, cursor pagination. Demo store until DB/auth phase." },
  servers: [{ url: "/api/v1" }],
  components: { securitySchemes: { bearerKey: { type: "http", scheme: "bearer" } } },
  security: [{ bearerKey: [] }],
  paths: {
    "/me": { get: { summary: "Workspace + key mode/scopes", responses: { "200": { description: "OK" }, "401": { description: "Invalid key" } } } },
    "/products": {
      get: { summary: "List products (cursor pagination)", responses: { "200": { description: "OK" } } },
      post: { summary: "Create product (Idempotency-Key supported)", responses: { "201": { description: "Created" }, "409": { description: "SKU exists / idempotency conflict" } } },
    },
    "/products/{id}": { get: { summary: "Get product", responses: { "200": { description: "OK" }, "404": { description: "Not found" } } } },
    "/orders": {
      get: { summary: "List orders", responses: { "200": { description: "OK" } } },
      post: { summary: "Create order record (pending-confirmation)", responses: { "201": { description: "Created" } } },
    },
    "/orders/{id}": { get: { summary: "Get order", responses: { "200": { description: "OK" }, "404": { description: "Not found" } } } },
    "/customers": { get: { summary: "List customers", responses: { "200": { description: "OK" } } } },
    "/conversations": { get: { summary: "List conversations", responses: { "200": { description: "OK" } } } },
    "/conversations/{id}/mode": { post: { summary: "Set conversation mode ai/human", responses: { "200": { description: "OK" } } } },
    "/leads": {
      get: { summary: "List leads", responses: { "200": { description: "OK" } } },
      post: { summary: "Create lead", responses: { "201": { description: "Created" } } },
    },
    "/inventory": { get: { summary: "Inventory summary (stock at cost, COGS)", responses: { "200": { description: "OK" } } } },
    "/inventory/purchases": { post: { summary: "Record purchase (updates stock)", responses: { "201": { description: "Created" } } } },
    "/inventory/transfer": { post: { summary: "Transfer stock between places", responses: { "200": { description: "OK" } } } },
    "/inventory/stock-notify": { post: { summary: "Capture back-in-stock notify", responses: { "201": { description: "Created" } } } },
    "/call-tasks": {
      get: { summary: "List call tasks", responses: { "200": { description: "OK" } } },
      post: { summary: "Create call task", responses: { "201": { description: "Created" } } },
    },
    "/call-tasks/{id}/outcome": { post: { summary: "Record call outcome", responses: { "200": { description: "OK" } } } },
    "/bookings": {
      get: { summary: "List bookings (pending, human-confirmed)", responses: { "200": { description: "OK" } } },
      post: { summary: "Create booking", responses: { "201": { description: "Created" } } },
    },
  },
};
export const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(self), geolocation=()",
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};
