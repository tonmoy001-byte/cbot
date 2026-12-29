import test from "node:test";
import assert from "node:assert/strict";
import {
  addPurchase, audit, authenticate, createApiKey, fixturePlatformStore,
  createWebhookEndpoint, deliverWebhook, emitWebhook, handleApi, handleMcp,
  inventorySummary, onDutyAgents, openApiSpec, revokeApiKey, signWebhook,
  startCall, toggleOnDuty, transferStock, verifyAuditChain,
  verifyWebhookSignature, type FetchFn,
} from "../src/lib/platform";

const t0 = 1_700_000_000_000;
const noFetch: FetchFn = async () => { throw new Error("fetch must not be called when gated"); };
function keyed() {
  const store = fixturePlatformStore(t0);
  const created = createApiKey(store, "test", ["read", "write"], t0, {});
  assert.ok("plain" in created);
  return { store, plain: (created as { plain: string }).plain };
}
const q = (s = "") => new URLSearchParams(s);

test("api keys: hashed storage, shown once, live gated, revoke blocks auth", () => {
  const store = fixturePlatformStore(t0);
  const live = createApiKey(store, "live", ["read"], t0, {});
  assert.equal(live.status, 403);
  const { plain } = keyed();
  const s2 = fixturePlatformStore(t0);
  const c = createApiKey(s2, "test", ["read"], t0, {}) as { plain: string; record: { id: string } };
  assert.match(c.plain, /^ak_test_/);
  assert.equal(JSON.stringify(s2.keys).includes(c.plain), false); // hash only
  assert.ok("key" in authenticate(s2, `Bearer ${c.plain}`, t0));
  assert.equal(authenticate(s2, "Bearer ak_test_wrong", t0).status, 401);
  assert.equal(authenticate(s2, null, t0).status, 401);
  revokeApiKey(s2, c.record.id, t0);
  assert.equal(authenticate(s2, `Bearer ${c.plain}`, t0).status, 401);
  assert.ok(plain.length > 10);
});

test("public API: me/products/orders/customers/conversations/leads/bookings + pagination", () => {
  const { store, plain } = keyed();
  const h = { authorization: `Bearer ${plain}` };
  assert.equal(handleApi(store, "GET", ["me"], q(), h, {}, t0).status, 200);
  const products = handleApi(store, "GET", ["products"], q("limit=2"), h, {}, t0);
  assert.equal(products.status, 200);
  const body = products.body as { data: unknown[]; pagination: { total: number; nextCursor: string } };
  assert.equal(body.data.length, 2);
  assert.equal(body.pagination.total, 4);
  const page2 = handleApi(store, "GET", ["products"], q(`limit=2&cursor=${body.pagination.nextCursor}`), h, {}, t0);
  assert.equal((page2.body as { data: unknown[] }).data.length, 2);
  for (const r of ["orders", "customers", "conversations", "leads", "bookings"])
    assert.equal(handleApi(store, "GET", [r], q(), h, {}, t0).status, 200, r);
  assert.equal(handleApi(store, "GET", ["nope"], q(), h, {}, t0).status, 404);
  assert.equal(handleApi(store, "GET", ["me"], q(), { authorization: null }, {}, t0).status, 401);
});

test("public API writes: validation, mode isolation, conversation mode, scopes", () => {
  const { store, plain } = keyed();
  const h = { authorization: `Bearer ${plain}` };
  assert.equal(handleApi(store, "POST", ["leads"], q(), h, { name: "A", phone: "123", interest: "x" }, t0).status, 400);
  const lead = handleApi(store, "POST", ["leads"], q(), h, { name: "A", phone: "01712345678", interest: "earbuds" }, t0);
  assert.equal(lead.status, 201);
  const mode = handleApi(store, "POST", ["conversations", "conv-demo-1", "mode"], q(), h, { mode: "human" }, t0);
  assert.equal((mode.body as { mode: string }).mode, "human");
  assert.equal(handleApi(store, "POST", ["conversations", "conv-demo-1", "mode"], q(), h, { mode: "robot" }, t0).status, 400);
  const readOnly = createApiKey(store, "test", ["read"], t0, {}) as { plain: string };
  assert.equal(handleApi(store, "POST", ["leads"], q(), { authorization: `Bearer ${readOnly.plain}` },
    { name: "A", phone: "01712345678", interest: "x" }, t0).status, 403);
});

test("rate limit 300/min/key enforced with headers", () => {
  const { store, plain } = keyed();
  const h = { authorization: `Bearer ${plain}` };
  let last = handleApi(store, "GET", ["me"], q(), h, {}, t0, 3);
  last = handleApi(store, "GET", ["me"], q(), h, {}, t0, 3);
  last = handleApi(store, "GET", ["me"], q(), h, {}, t0, 3);
  assert.equal(last.status, 200);
  assert.equal(last.headers?.["X-RateLimit-Limit"], "3");
  const blocked = handleApi(store, "GET", ["me"], q(), h, {}, t0, 3);
  assert.equal(blocked.status, 429);
  // next minute resets
  assert.equal(handleApi(store, "GET", ["me"], q(), h, {}, t0 + 60_000, 3).status, 200);
});

test("idempotency: replay same body once, conflict on different body", () => {
  const { store, plain } = keyed();
  const h = { authorization: `Bearer ${plain}`, idempotencyKey: "order-123" };
  const payload = { customer: "Rahim", phone: "01712345678", totalBdt: 1510, items: [{ sku: "DEMO-001", qty: 1 }] };
  const first = handleApi(store, "POST", ["orders"], q(), h, payload, t0);
  const replay = handleApi(store, "POST", ["orders"], q(), h, payload, t0);
  assert.equal(first.status, 201);
  assert.equal((replay.body as { id: string }).id, (first.body as { id: string }).id);
  assert.equal((replay.body as { idempotentReplay: boolean }).idempotentReplay, true);
  assert.equal(store.orders.filter((o) => o.customer === "Rahim").length, 1);
  assert.equal(handleApi(store, "POST", ["orders"], q(), h, { ...payload, totalBdt: 999 }, t0).status, 409);
});

test("webhooks: https validation, HMAC sign/verify, gated delivery, retry log", async () => {
  const store = fixturePlatformStore(t0);
  assert.equal(createWebhookEndpoint(store, "http://example.com/hook", ["order.created"], t0).status, 400);
  const created = createWebhookEndpoint(store, "https://example.com/hook", ["order.created", "test.ping"], t0);
  assert.equal(created.status, 201);
  const secret = (created as { secret: string }).secret;
  const payload = JSON.stringify({ event: "test.ping" });
  const sig = signWebhook(secret, t0, payload);
  assert.equal(verifyWebhookSignature(secret, sig, payload, t0), true);
  assert.equal(verifyWebhookSignature(secret, sig, payload + "x", t0), false);
  assert.equal(verifyWebhookSignature(secret, sig, payload, t0 + 10 * 60_000), false); // stale
  const deliveries = emitWebhook(store, "test.ping", { demo: true }, t0);
  assert.equal(deliveries.length, 1);
  const gated = await deliverWebhook(store, deliveries[0].id, payload, {}, noFetch, t0);
  assert.equal(gated.status, 503);
  assert.equal(deliveries[0].status, "blocked-not-enabled");
  let calls = 0;
  const flaky: FetchFn = async () => { calls++; return { ok: calls >= 3, status: calls >= 3 ? 200 : 500 }; };
  const delivered = await deliverWebhook(store, deliveries[0].id, payload, { WEBHOOK_DELIVERY_ENABLED: "true" }, flaky, t0);
  assert.equal(delivered.status, 200);
  assert.equal(deliveries[0].attempts.length, 3);
});

test("MCP: auth required, tools/list, tools/call, unknown tool/method", () => {
  const { store, plain } = keyed();
  assert.equal(handleMcp(store, null, { jsonrpc: "2.0", id: 1, method: "tools/list" }, t0).status, 401);
  const list = handleMcp(store, `Bearer ${plain}`, { jsonrpc: "2.0", id: 1, method: "tools/list" }, t0);
  assert.match(JSON.stringify(list.body), /list_products/);
  const call = handleMcp(store, `Bearer ${plain}`, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_products", arguments: { limit: 2 } } }, t0);
  assert.match(JSON.stringify(call.body), /DEMO-001/);
  const mode = handleMcp(store, `Bearer ${plain}`, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "set_conversation_mode", arguments: { id: "conv-demo-1", mode: "human" } } }, t0);
  assert.match(JSON.stringify(mode.body), /human/);
  assert.match(JSON.stringify(handleMcp(store, `Bearer ${plain}`, { id: 4, method: "tools/call", params: { name: "nope" } }, t0).body), /Unknown tool/);
  assert.match(JSON.stringify(handleMcp(store, `Bearer ${plain}`, { id: 5, method: "nope" }, t0).body), /Unknown MCP method/);
});

test("audit hash chain verifies and detects tamper", () => {
  const store = fixturePlatformStore(t0);
  audit(store, "owner", "a", "x", "one", t0);
  audit(store, "owner", "b", "y", "two", t0 + 1);
  assert.equal(verifyAuditChain(store.audit), true);
  store.audit[0].detail = "tampered";
  assert.equal(verifyAuditChain(store.audit), false);
});

test("team on-duty + call desk gated, no fake call", async () => {
  const store = fixturePlatformStore(t0);
  assert.deepEqual(onDutyAgents(store).map((m) => m.id), ["tm1", "tm2"]);
  toggleOnDuty(store, "tm2", t0);
  assert.deepEqual(onDutyAgents(store).map((m) => m.id), ["tm1"]);
  const blocked = await startCall(store, "01712345678", {}, noFetch, t0);
  assert.equal(blocked.status, 503);
  assert.equal(store.calls[0].status, "blocked-not-connected");
  assert.equal((await startCall(store, "123", {}, noFetch, t0)).status, 400);
});

test("inventory maths: purchase stock, transfer guard, profit summary", () => {
  const store = fixturePlatformStore(t0);
  const before = inventorySummary(store);
  assert.equal(before.revenueBdt, 1510);
  const bad = addPurchase(store, { supplierId: "nope", productId: "p1", qty: 1, unitCostBdt: 1, place: "Main shop" }, t0);
  assert.match(bad.error!, /Supplier/);
  const ok = addPurchase(store, { supplierId: "sup1", productId: "p1", qty: 10, unitCostBdt: 900, place: "Warehouse" }, t0);
  assert.equal(ok.purchase!.totalBdt, 9000);
  assert.equal(store.products.find((p) => p.id === "p1")!.stock, 28);
  assert.match(transferStock(store, "p1", "Warehouse", "Main shop", 99).error!, /Not enough/);
  assert.ok("from" in transferStock(store, "p1", "Warehouse", "Main shop", 4));
  const after = inventorySummary(store);
  assert.equal(after.purchaseCostBdt, 9000);
  assert.equal(after.netDemoBdt, 1510 - 9000 - 300);
  assert.ok(after.lowStock.length >= 1); // charger stock 0 at reorder 5
});

test("openapi spec covers v1 routes", () => {
  assert.equal(openApiSpec.openapi, "3.1.0");
  for (const p of ["/me", "/products", "/orders", "/customers", "/conversations/{id}/mode", "/leads", "/bookings"])
    assert.ok(p in openApiSpec.paths, p);
});
