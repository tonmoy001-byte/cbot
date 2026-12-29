import { test } from "node:test";
import assert from "node:assert/strict";
import { fixtureBrain } from "../src/lib/catalog";
import { applyPayload, createOrder, flushBatch, newCustomerConversation, receiveMessage, fixtureEngine } from "../src/lib/conversation";
import { MetaChannelAdapter, getMetaConfig } from "../src/lib/meta";
import { createPublicOrder, getPublicOrder, newOrderStore } from "../src/lib/orders";
import { normalizeWelcome, parsePayload, productCard, resolveWelcome, defaultWelcome, slashMatches } from "../src/lib/sequence";
import { postWidgetMessage, createWidgetStore } from "../src/lib/surfaces";

test("welcome resolves ordered free steps, media without https URL falls back to text", () => {
  const out = resolveWelcome(defaultWelcome, fixtureBrain, "https://cbot-ivory.vercel.app");
  assert.deepEqual(out.map((o) => o.kind), ["text", "text", "cards", "quick-replies"]);
  assert.ok(out.every((o) => o.free));
  const withMedia = normalizeWelcome({ enabled: true, steps: [
    { id: "a", kind: "audio", title: "Voice", body: "voice caption", url: "https://cdn.example/voice.mp3", enabled: true },
    { id: "b", kind: "image", title: "Offer", body: "offer fallback", url: "http://insecure.example/x.jpg", enabled: true },
  ] });
  const resolved = resolveWelcome(withMedia, fixtureBrain);
  assert.equal(resolved[0].kind, "media");
  assert.deepEqual([resolved[1].kind, resolved[1].kind === "text" && resolved[1].text], ["text", "offer fallback"]);
});

test("first message welcome once per customer, free ledger, no repeat, product card after answer", () => {
  const t0 = Date.now();
  const created = newCustomerConversation(fixtureEngine(t0));
  let s = receiveMessage(created.state, created.id, "hi", t0);
  s = flushBatch(s, fixtureBrain, created.id, t0 + 1000, { origin: "https://cbot-ivory.vercel.app" });
  const conv = () => s.conversations.find((c) => c.id === created.id)!;
  assert.ok(conv().welcomeSentAt);
  assert.equal(s.ledger.find((l) => l.type === "welcome-sequence")?.credits, 0);
  assert.equal(s.credits, 50);
  assert.ok(conv().messages.some((m) => m.outbound?.kind === "cards"));
  assert.ok(conv().messages.some((m) => m.outbound?.kind === "quick-replies"));
  const count = conv().messages.length;
  s = receiveMessage(s, created.id, "earbuds dam koto?", t0 + 2000);
  s = flushBatch(s, fixtureBrain, created.id, t0 + 3000);
  assert.equal(s.ledger.filter((l) => l.type === "welcome-sequence").length, 1);
  assert.ok(conv().messages.length > count);
  assert.equal(conv().messages.at(-1)?.outbound?.kind, "cards");
  assert.equal(s.credits, 49);
});

test("product card buttons Order/Details/order page; payloads category/details/order grounded", () => {
  const card = productCard(fixtureBrain.products[0], "https://cbot-ivory.vercel.app");
  assert.deepEqual(card.buttons.map((b) => b.title), ["Order korun", "Details"]);
  assert.equal(card.buttons[0].url, "https://cbot-ivory.vercel.app/order/p1");
  assert.equal(card.buttons[1].url, "https://cbot-ivory.vercel.app/landing/wireless-earbuds");
  const noOrigin = productCard(fixtureBrain.products[0]);
  assert.deepEqual(noOrigin.buttons.map((b) => b.payload), ["CBOT_ORDER:p1", "CBOT_DETAILS:p1"]);
  assert.deepEqual(parsePayload("CBOT_CATEGORY:Audio"), { action: "category", value: "Audio" });
  let s = fixtureEngine();
  s = applyPayload(s, fixtureBrain, "c1", "CBOT_CATEGORY:Audio", Date.now(), "https://cbot-ivory.vercel.app");
  assert.equal(s.conversations[0].messages.at(-1)?.outbound?.kind, "cards");
  s = applyPayload(s, fixtureBrain, "c1", "CBOT_DETAILS:p1");
  assert.match(s.conversations[0].messages.at(-2)!.text, /code DEMO-001/);
  s = applyPayload(s, fixtureBrain, "c1", "CBOT_ORDER:p1", Date.now(), "https://cbot-ivory.vercel.app");
  assert.match(s.conversations[0].messages.at(-2)!.text, /\/order\/p1/);
});

test("Graph generic template carousel + quick replies + media payload shapes, no fake without token", async () => {
  const bodies: Record<string, unknown>[] = [];
  const adapter = new MetaChannelAdapter(getMetaConfig({ PAGE_ACCESS_TOKEN: "t" }), async (_url, init) => {
    bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ message_id: "m" }) };
  });
  await adapter.sendOutbound("psid", { kind: "cards", free: true, source: "t",
    cards: [{ title: "Earbuds", subtitle: "৳1,450, stock 18", buttons: [
      { title: "Order korun", payload: "CBOT_ORDER:p1" }, { title: "Order page", url: "https://x.example/order/p1" }] }] }, Date.now());
  const elements = (bodies[0].message as { attachment: { payload: { elements: { buttons: { type: string }[] }[] } } })
    .attachment.payload.elements;
  assert.deepEqual(elements[0].buttons.map((b) => b.type), ["postback", "web_url"]);
  await adapter.sendOutbound("psid", { kind: "quick-replies", text: "Category?", free: true, source: "t",
    replies: [{ title: "Audio", payload: "CBOT_CATEGORY:Audio" }] }, Date.now());
  assert.ok((bodies[1].message as { quick_replies: unknown[] }).quick_replies.length === 1);
  const noToken = new MetaChannelAdapter(getMetaConfig({}));
  const r = await noToken.sendMedia("psid", "image", "https://cdn.example/x.jpg", Date.now());
  assert.equal(r.error, "not_configured");
});

test("public order page backend: pending COD, totals in code, status token hash gate, receipt card in chat", () => {
  const store = newOrderStore();
  const r = createPublicOrder(store, fixtureBrain, { productId: "p1", variant: "Black", qty: 1, zone: "Dhaka",
    name: "Demo", phone: "01712345678", address: "Dhaka" });
  assert.equal(r.order?.status, "pending");
  assert.equal(r.order?.total, 1510);
  assert.ok(r.statusPath?.startsWith("/order/status/"));
  assert.equal(getPublicOrder(store, r.order!.id, r.token!)?.total, 1510);
  assert.equal(getPublicOrder(store, r.order!.id, "wrong-token"), null);
  assert.equal(createPublicOrder(store, fixtureBrain, { productId: "p2", variant: "20W", zone: "Dhaka",
    name: "Demo", phone: "01712345678", address: "Dhaka" }).error?.includes("stock 0"), true);
  const chat = createOrder(fixtureEngine(), fixtureBrain, { conversationId: "c1", productId: "p1", qty: 1,
    zone: "Dhaka", discountReq: 0, name: "Demo", phone: "01712345678", address: "Dhaka" });
  assert.equal(chat.state.conversations[0].messages.at(-1)?.outbound?.kind, "cards");
});

test("saved slash picker + widget first-message sequence", () => {
  assert.equal(slashMatches("/del", fixtureBrain.savedReplies)[0].shortcut, "delivery");
  assert.equal(slashMatches("del", fixtureBrain.savedReplies).length, 0);
  const r = postWidgetMessage(createWidgetStore(), "v1", "hi", fixtureBrain);
  assert.ok(r.reply?.sequence?.some((o) => o.kind === "cards"));
  assert.match(r.reply!.text, /AI assistant/);
});
