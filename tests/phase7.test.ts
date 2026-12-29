import test from "node:test";
import assert from "node:assert/strict";
import { fixtureBrain } from "../src/lib/catalog";
import {
  WIDGET_DAILY_LIMIT, addToCart, calendarByDay, cartTotals, checkoutCod,
  createSocialPost, createWidgetStore, dhakaDayKey, dueSocialPosts,
  getSurfacesConfig, parseWhatsAppWebhook, pollWidgetMessages, postWidgetMessage,
  publishSocialPost, replyTikTokComment, runDueSocial, sendInstagramReply,
  sendWhatsApp, surfacesHealth, whatsappWindowCheck, widgetEmbedSnippet,
  type FetchFn,
} from "../src/lib/surfaces";

const t0 = 1_700_000_000_000;
const noFetch: FetchFn = async () => { throw new Error("fetch must not be called when not configured"); };

test("widget: AI disclosure first reply, grounded answer, cursor polling", () => {
  let store = createWidgetStore();
  const r1 = postWidgetMessage(store, "v1", "earbuds dam koto?", fixtureBrain, t0);
  store = r1.store;
  assert.equal(r1.status, 200);
  assert.match(r1.reply!.text, /AI assistant/);
  assert.match(r1.reply!.text, /1,450/);
  const r2 = postWidgetMessage(store, "v1", "delivery time", fixtureBrain, t0 + 1000);
  store = r2.store;
  assert.doesNotMatch(r2.reply!.text, /You are chatting/); // disclosure once
  const all = pollWidgetMessages(store, "v1", 0);
  assert.equal(all.messages.length, 4);
  const after = pollWidgetMessages(store, "v1", all.messages[1].seq);
  assert.equal(after.messages.length, 2);
  assert.equal(after.cursor, all.cursor);
  assert.equal(pollWidgetMessages(store, "other", 0).messages.length, 0);
  assert.match(widgetEmbedSnippet("https://shop.example"), /cbot-widget\.js/);
});

test("widget: 200 msgs/visitor/day limit, per visitor, resets next Dhaka day", () => {
  const store = createWidgetStore();
  store.counts[`v1:${dhakaDayKey(t0)}`] = WIDGET_DAILY_LIMIT - 1;
  const ok = postWidgetMessage(store, "v1", "earbuds?", fixtureBrain, t0);
  assert.equal(ok.status, 200);
  assert.equal(ok.remaining, 0);
  const blocked = postWidgetMessage(ok.store, "v1", "earbuds?", fixtureBrain, t0);
  assert.equal(blocked.status, 429);
  assert.match(blocked.error!, /200/);
  // another visitor unaffected; next day unaffected
  assert.equal(postWidgetMessage(ok.store, "v2", "earbuds?", fixtureBrain, t0).status, 200);
  assert.equal(postWidgetMessage(ok.store, "v1", "earbuds?", fixtureBrain, t0 + 86400_000).status, 200);
});

test("shop cart totals: delivery, free-above, discount cap, stock cap", () => {
  let cart = addToCart([], "p1", 1, fixtureBrain, "Black").cart;
  let t = cartTotals(cart, fixtureBrain, "Dhaka", 500, "WELCOME");
  assert.equal(cartTotals(cart, fixtureBrain, "Dhaka", 500).discount, 0); // no code, no public discount
  assert.equal(t.subtotal, 1450);
  assert.equal(t.delivery, 60);
  assert.equal(t.discount, 100); // capped in code
  assert.equal(t.total, 1410);
  cart = addToCart(cart, "p1", 1, fixtureBrain, "Black").cart; // 2 x 1450 = 2900, free Dhaka delivery
  t = cartTotals(cart, fixtureBrain, "Dhaka");
  assert.equal(t.delivery, 0);
  assert.equal(t.total, 2900);
  assert.equal(cartTotals(cart, fixtureBrain, "nowhere").total, null); // never guess
  assert.match(addToCart([], "p2", 1, fixtureBrain).error!, /out of stock/);
  const capped = addToCart([], "p4", 99, fixtureBrain, "M");
  assert.equal(capped.cart[0].qty, 12);
});

test("shop COD checkout validation, demo-labelled, payment gated", () => {
  const cart = addToCart([], "p3", 2, fixtureBrain).cart;
  assert.match(checkoutCod(cart, fixtureBrain, { name: "A", phone: "123", address: "Dhaka", zone: "Dhaka" }).error!, /mobile/);
  assert.match(checkoutCod([], fixtureBrain, { name: "A", phone: "01712345678", address: "Dhaka", zone: "Dhaka" }).error!, /empty/);
  const ok = checkoutCod(cart, fixtureBrain, { name: "Rahim", phone: "01712345678", address: "Mirpur, Dhaka", zone: "Dhaka" }, t0);
  assert.equal(ok.order!.totalBdt, 960); // 450x2 + 60
  assert.equal(ok.order!.demo, true);
  assert.match(ok.order!.payment, /not connected/);
});

test("social scheduler: create validation, due, calendar, publish gated", async () => {
  assert.match(createSocialPost("", ["facebook"], t0).error!, /required/);
  assert.match(createSocialPost("hi", [], t0).error!, /platform/);
  const post = createSocialPost("Eid offer demo", ["facebook", "instagram", "tiktok"], t0 + 3600_000, t0).post!;
  assert.equal(dueSocialPosts([post], t0).length, 0);
  assert.equal(dueSocialPosts([post], t0 + 3600_000).length, 1);
  assert.equal(Object.values(calendarByDay([post]))[0][0].id, post.id);
  const published = await publishSocialPost(getSurfacesConfig({}), post, noFetch);
  assert.equal(published.status, "blocked-not-connected"); // never fake-published
  assert.equal(published.results.every((r) => r.status.includes("not_configured")), true);
  const run = await runDueSocial([post], getSurfacesConfig({}), t0 + 3600_000, noFetch);
  assert.equal(run.processed, 1);
  assert.equal(run.published, 0);
});

test("adapters not_configured: IG, WhatsApp, TikTok fetch never called", async () => {
  const c = getSurfacesConfig({});
  assert.equal(surfacesHealth(c).instagram.status, "not_connected");
  assert.match(surfacesHealth(c).whatsapp.route, /official/);
  assert.equal((await sendInstagramReply(c, "123", "hi", noFetch)).status, "not_configured");
  assert.equal((await sendWhatsApp(c, { kind: "template", to: "8801712345678", templateName: "order_update" }, t0, noFetch)).status, "not_configured");
  assert.equal((await replyTikTokComment(c, "v1", "c1", "thanks", noFetch)).status, "not_configured");
});

test("WhatsApp template window: free-form inside 24h, template outside", async () => {
  const inside = whatsappWindowCheck({ kind: "text", to: "8801", text: "hi", lastCustomerAt: t0 }, t0 + 23 * 3600_000);
  assert.equal(inside.allowed, true);
  const outside = whatsappWindowCheck({ kind: "text", to: "8801", text: "hi", lastCustomerAt: t0 }, t0 + 25 * 3600_000);
  assert.equal(outside.allowed, false);
  assert.match(outside.reason, /template/);
  assert.equal(whatsappWindowCheck({ kind: "template", to: "8801", templateName: "order_update" }, t0 + 99 * 3600_000).allowed, true);

  const configured = getSurfacesConfig({ WHATSAPP_ACCESS_TOKEN: "test-token", WHATSAPP_PHONE_NUMBER_ID: "12345" });
  const blocked = await sendWhatsApp(configured, { kind: "text", to: "8801712345678", text: "hi", lastCustomerAt: t0 }, t0 + 25 * 3600_000, noFetch);
  assert.equal(blocked.status, "window_expired");
  let calledUrl = "";
  const fakeFetch: FetchFn = async (url) => { calledUrl = url; return { ok: true, status: 200, json: async () => ({ messages: [{ id: "wamid.1" }] }) }; };
  const sent = await sendWhatsApp(configured, { kind: "template", to: "8801712345678", templateName: "order_update" }, t0, fakeFetch);
  assert.equal(sent.ok, true);
  assert.match(calledUrl, /12345\/messages/);
});

test("WhatsApp webhook parser + IG configured send via injected fetch", async () => {
  const events = parseWhatsAppWebhook({ entry: [{ changes: [{ value: { messages: [
    { from: "8801712345678", id: "wamid.9", timestamp: "1700000000", type: "text", text: { body: "earbuds dam koto?" } },
    { from: "8801712345678", id: "wamid.10", timestamp: "1700000060", type: "audio" },
  ] } }] }] });
  assert.equal(events.length, 2);
  assert.equal(events[0].text, "earbuds dam koto?");
  assert.equal(events[1].type, "audio");
  const ig = getSurfacesConfig({ IG_ACCESS_TOKEN: "t", IG_USER_ID: "99" });
  const fakeFetch: FetchFn = async () => ({ ok: true, status: 200, json: async () => ({ id: "mid.1" }) });
  assert.equal((await sendInstagramReply(ig, "555", "hello", fakeFetch)).ok, true);
});
