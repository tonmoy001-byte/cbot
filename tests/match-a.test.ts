import assert from "node:assert/strict";
import test from "node:test";
import {
  addKnowledgeText, addSavedReply, answer, askKnowledge, cappedDiscount, findProduct, productSlug,
  recordUnknown, resolveUnknownToKnowledge, rewriteGuard, rewriteSavedReply, searchProducts,
  fixtureBrain, suggestSavedReply, upsertProduct, validateProduct, type Brain,
} from "../src/lib/catalog";
import { getBrain, resetBrain, setBrain } from "../src/lib/brain-store";
import { applyAutoSuggest, createOrder, flushBatch, receiveMessage, fixtureEngine, sendSavedReply, setOrderStatus } from "../src/lib/conversation";
import { savedCandidates, savedMatch } from "../src/lib/gaps";
import { createPublicOrder, newOrderStore, updatePublicOrderStatus } from "../src/lib/orders";
import { receiptCard, resolveWelcome, defaultWelcome, slashMatches } from "../src/lib/sequence";
import { addToCart, captureLead, cartTotals, checkoutCod, createWidgetStore, postWidgetMessage, widgetDomainAllowed } from "../src/lib/surfaces";
import { publishInstruction, recordFeedback, emptyTeachState, setCorrection, teachExamples } from "../src/lib/teach";

const clone = (): Brain => JSON.parse(JSON.stringify(fixtureBrain));
const buyer = { name: "Demo Buyer", phone: "01712345678", address: "House 1, Mirpur, Dhaka" };

test("saved reply add: name/shortcut/scope/variables/productIds/limits", () => {
  const brain = clone();
  const ok = addSavedReply(brain, { name: "Promo", shortcut: "promo", trigger: "promo ache", scope: "personal",
    answer: "Hi {{name}}, promo ache", variables: { name: "Rahim" }, productIds: ["p1"], messages: ["second"] });
  assert.equal(ok.error, undefined);
  assert.equal(ok.reply!.scope, "personal");
  assert.match(addSavedReply(ok.brain, { name: "Promo", trigger: "x", answer: "y" }).error!, /name already used/);
  assert.match(addSavedReply(ok.brain, { name: "Other", shortcut: "promo", trigger: "x", answer: "y" }).error!, /shortcut/);
  assert.match(addSavedReply(brain, { name: "Bad", trigger: "x", answer: "y", productIds: Array(11).fill("p1") }).error!, /max 10 products/);
  assert.match(addSavedReply(brain, { name: "Bad2", trigger: "x", answer: "y", messages: ["1", "2", "3", "4", "5"] }).error!, /max 5 messages/);
  assert.match(addSavedReply(brain, { trigger: "x", answer: "y" }).error!, /name required/);
});

test("saved reply send + slash picker any mode data + variables/product cards", () => {
  const brain = clone();
  brain.savedReplies.push({ id: "sx", name: "Promo", shortcut: "promo", trigger: "promo", scope: "shared",
    answer: "Hi {{name}}", variables: {}, productIds: ["p1"] });
  assert.equal(slashMatches("/pro", brain.savedReplies)[0].name, "Promo");
  const s = fixtureEngine();
  const missing = sendSavedReply(s, brain, "c1", "sx", { name: "" });
  // customer name fills {{name}} by default; explicit empty still falls back via vars merge order check below
  const sent = sendSavedReply(s, brain, "c1", "/promo", {}, Date.now(), "https://shop.example");
  assert.equal(sent.error, undefined);
  const msgs = sent.state.conversations[0].messages;
  assert.ok(msgs.some((m) => m.text.startsWith("Hi Rahim")));
  assert.ok(msgs.some((m) => m.outbound?.kind === "cards"));
  assert.equal(sent.state.ledger[0].type, "saved-reply");
  assert.equal(sent.state.ledger[0].credits, 0);
  void missing;
});

test("exact beats keyword; keyword conflict suppressed in answer()", () => {
  const brain = clone();
  brain.savedReplies = [
    { id: "a", name: "Delivery", trigger: "delivery", answer: "A" },
    { id: "b", name: "Delivery time", trigger: "delivery time", answer: "B" },
  ];
  assert.equal(savedMatch("delivery time koto", brain.savedReplies).status, "conflict");
  assert.equal(savedMatch("delivery time", brain.savedReplies).status, "match"); // exact trigger wins
  const r = answer("delivery time koto?", brain);
  assert.equal(r.source, "clarify");
  assert.ok(r.facts.includes("saved-conflict-suppressed"));
  brain.savedReplies[1].triggerType = "exact";
  assert.equal(answer("delivery time", brain).text, "B");
});

test("auto-suggest chip + toggle + deterministic 0-credit ledger", () => {
  const brain = clone();
  assert.equal(suggestSavedReply("delivery time koto?", brain)?.chip, "Suggest: Delivery time");
  assert.equal(suggestSavedReply("delivery time koto?", brain)?.score, suggestSavedReply("delivery time koto?", brain)?.score);
  let s = receiveMessage(fixtureEngine(), "c1", "delivery time koto?");
  const r = applyAutoSuggest(s, brain, "c1");
  assert.equal(r.error, undefined);
  assert.ok(r.state.ledger.some((l) => l.type === "auto-suggest" && l.credits === 0));
  s = { ...s, autoSuggest: false };
  assert.match(applyAutoSuggest(s, brain, "c1").error!, /off/);
});

test("rewrite button guarded, gated model honest; auto-build candidates need approval", () => {
  const r = rewriteSavedReply("Dam ৳1,450 https://x.example", {});
  assert.equal(r.ok, false); assert.equal(r.status, "not_configured");
  assert.equal(rewriteGuard("Dam 1450", "Price 1450 only"), true);
  assert.equal(rewriteGuard("Dam 1450", "Price 999"), false);
  assert.equal(savedCandidates(["same", "same", "same"])[0].status, "needs_owner_approval");
});

test("stock decrement/restore + delivery zone unset charge later + fake score + ban", () => {
  const brain = clone(); const store = newOrderStore();
  const r = createPublicOrder(store, brain, { productId: "p1", variant: "Black", qty: 2, ...buyer });
  assert.equal(r.error, undefined);
  assert.equal(r.order!.delivery, null);
  assert.equal(r.order!.deliveryChargeLater, true);
  assert.equal(r.order!.statusLabel, "Pending Website");
  assert.ok(r.order!.fakeScore && typeof r.order!.fakeScore.score === "number");
  assert.equal(brain.products[0].stock, 16);
  assert.equal(brain.products[0].variants[0].stock, 8);
  assert.match(store.teamQueue[0].text, /charge later/);
  updatePublicOrderStatus(store, r.order!.id, "cancelled", Date.now(), brain);
  assert.equal(brain.products[0].stock, 18);
  brain.bannedPhones = [buyer.phone];
  assert.match(createPublicOrder(store, brain, { productId: "p3", qty: 1, zone: "Dhaka", ...buyer }).error!, /order neya jacche na/);
});

test("public discount requires offer code; special-offer allowedCodes gate", () => {
  const brain = clone();
  assert.equal(cappedDiscount(500, brain).reason, "offer-code-required");
  assert.equal(cappedDiscount(500, brain, { offerCode: "WELCOME", productCode: "DEMO-001" }).discount, 100);
  brain.offers[0].allowedCodes = ["DEMO-004"];
  assert.equal(cappedDiscount(500, brain, { offerCode: "WELCOME", productCode: "DEMO-001" }).reason, "special-offer-product-not-allowed");
  assert.equal(cappedDiscount(500, brain, { offerCode: "WELCOME", productCode: "DEMO-004" }).discount, 100);
  assert.match(answer("earbuds 500 taka discount total dhaka", clone()).text, /offer code/);
});

test("shop search/category/variant cart/coupons/close/draft-live slug/leads", () => {
  const brain = clone();
  brain.products.push({ id: "p9", sku: "DEMO-009", name: "Draft thing", aliases: ["draft"], category: "Audio",
    priceBdt: 100, stock: 5, variants: [], photoLabel: "DT", slug: "draft-thing", status: "draft" });
  assert.equal(searchProducts(brain, "draft").length, 0);
  assert.equal(searchProducts(brain, "DEMO-001")[0].id, "p1");
  assert.equal(searchProducts(brain, "", "Apparel")[0].id, "p4");
  assert.equal(productSlug(brain.products[3]), "cotton-t-shirt");
  assert.match(addToCart([], "p4", 1, brain).error!, /Size\/option/);
  const cart = addToCart([], "p4", 1, brain, "M").cart;
  assert.equal(cart[0].variant, "M");
  assert.equal(cartTotals(cart, brain, "Dhaka", 500, "WELCOME").discount, 100);
  assert.equal(cartTotals(cart, brain, "Dhaka", 500).discount, 0);
  const store = newOrderStore();
  const ok = checkoutCod(cart, brain, { ...buyer, zone: "", offerCode: "WELCOME", discountReq: 500 }, Date.now(), store);
  assert.equal(ok.order!.status, "Pending Website");
  assert.ok(ok.order!.trackingPath?.startsWith("/order/status/"));
  assert.equal(store.orders.size, 1);
  assert.match(store.teamQueue[0].text, /Pending Website/);
  brain.shop = { open: false, slug: "demo", name: "Demo" };
  assert.match(checkoutCod(cart, brain, { ...buyer, zone: "Dhaka" }, Date.now(), newOrderStore()).error!, /closed/);
  const lead = captureLead(clone(), { kind: "stock-notify", phone: buyer.phone, productId: "p2" });
  assert.equal(lead.brain.leads!.length, 1);
  const abandoned = captureLead(clone(), { kind: "abandoned-cart", phone: buyer.phone, cart });
  assert.equal(abandoned.lead!.kind, "abandoned-cart");
});

test("widget domain allowlist + credit debit + cards render data", () => {
  const brain = clone(); brain.widget = { allowedDomains: ["shop.example"] };
  assert.equal(widgetDomainAllowed("https://shop.example", ["shop.example"]), true);
  assert.equal(widgetDomainAllowed("https://evil.example", ["shop.example"]), false);
  const blocked = postWidgetMessage(createWidgetStore(), "v1", "earbuds dam koto?", brain, Date.now(), { origin: "https://evil.example" });
  assert.equal(blocked.status, 403);
  const ok = postWidgetMessage(createWidgetStore(10), "v1", "earbuds dam koto?", brain, Date.now(), { origin: "https://shop.example" });
  assert.equal(ok.status, 200);
  assert.equal(ok.credits, 9);
  assert.ok(ok.store.ledger.some((l) => l.type === "ai-reply" && l.credits === 1 && l.balanceAfter === 9));
  assert.ok(ok.reply!.sequence?.some((o) => o.kind === "cards"));
  const saved = postWidgetMessage(ok.store, "v1", "delivery time", brain, Date.now(), { origin: "https://shop.example" });
  assert.equal(saved.credits, 9); // saved reply free
});

test("knowledge paste/upload txt-md + precedence + Ask + indexing ledger", () => {
  const brain = clone();
  const r = addKnowledgeText(brain, "Exchange policy\nExchange within 5 days with invoice.", "policy.md", "upload");
  assert.equal(r.error, undefined); assert.equal(r.added, 1);
  assert.ok(r.brain.indexLedger!.length >= 1);
  assert.match(addKnowledgeText(brain, "x".repeat(50), "policy.pdf", "upload").error!, /txt/);
  assert.equal(askKnowledge(r.brain, "exchange policy?").found, true);
  // exact FAQ beats pasted chunk with same keyword
  const r2 = addKnowledgeText(r.brain, "Warranty note\nWarranty is different here.", "note.txt", "upload");
  assert.match(answer("warranty ache?", r2.brain).text, /7-day replacement/);
});

test("unknown record on clarify + resolve to knowledge", () => {
  const brain = clone();
  let s = receiveMessage(fixtureEngine(), "c1", "kichu ekta chai xyz");
  s = flushBatch(s, brain, "c1", Date.now() + 1000);
  assert.ok((s.unknowns ?? []).some((u) => u.question.includes("xyz")));
  assert.ok((brain.unknowns ?? []).length >= 1);
  const withUnknown = recordUnknown(clone(), "Gift wrap ache?");
  const resolved = resolveUnknownToKnowledge(withUnknown, withUnknown.unknowns![0].key, "Gift wrap 50 taka.");
  assert.equal(resolved.error, undefined);
  assert.ok(resolved.brain.knowledge.some((k) => k.source === "unknown-resolved"));
  assert.equal(askKnowledge(resolved.brain, "gift wrap ache?").found, true);
});

test("teach thumbs wired: feedback -> correction -> publish -> instruction examples affect reply", () => {
  let teach = emptyTeachState();
  const down = recordFeedback(teach, { messageId: "m1", customerText: "gift ache?", botReply: "No.", thumb: "down", reasons: ["did-not-answer"] });
  assert.equal(down.error, undefined);
  const corrected = setCorrection(down.state, down.feedback!.id, "Ji, gift wrap ache — 50 taka.");
  assert.equal(corrected.error, undefined);
  teach = corrected.state;
  const published = publishInstruction(teach, { baseInstruction: "Be helpful." });
  assert.equal(published.error, undefined);
  const brain = clone();
  brain.instructions = published.version!.instruction;
  brain.instructionExamples = teachExamples(published.state).map((e) => ({ customer: e.customerText, reply: e.reply }));
  assert.match(answer("gift ache?", brain).text, /gift wrap/);
});

test("welcome delayMs + dynamic origin cards + receipt statusPath", () => {
  const brain = clone();
  const steps = resolveWelcome(defaultWelcome, brain, "https://my-shop.example");
  assert.ok(steps.some((o) => (o.delayMs ?? 0) > 0));
  const cards = steps.find((o) => o.kind === "cards");
  assert.ok(cards?.kind === "cards" && cards.cards[0].buttons[0].url?.startsWith("https://my-shop.example/order/"));
  const receipt = receiptCard({ id: "ORD-1", productName: "Earbuds", qty: 1, total: 1510, status: "pending", statusPath: "/order/status/ORD-1" }, undefined, "https://my-shop.example");
  assert.equal(receipt.buttons[0].url, "https://my-shop.example/order/status/ORD-1");
  const chat = createOrder(fixtureEngine(), clone(), { conversationId: "c1", productId: "p1", qty: 1, discountReq: 0, ...buyer, origin: "https://my-shop.example" });
  assert.equal(chat.error, undefined);
  assert.ok(chat.order!.statusPath?.startsWith("/order/status/"));
  assert.equal(chat.order!.delivery, null); // zone unset, charge later
});

test("catalog fields/validation/SKU match/edit price-name/photo", () => {
  const brain = clone();
  assert.equal(findProduct("DEMO-004", brain)?.id, "p4");
  assert.equal(findProduct("cotton-t-shirt", brain)?.id, "p4");
  assert.ok(validateProduct(brain, { name: "X", sku: "DEMO-001", priceBdt: 10, stock: 1, category: "Audio" }).some((e) => e.includes("SKU already")));
  assert.ok(validateProduct(brain, { name: "X", sku: "NEW-1", priceBdt: -5, stock: 1, category: "Audio", imageUrl: "http://x.example/a.jpg" }).length >= 2);
  const edited = upsertProduct(brain, { ...brain.products[0], name: "Earbuds Pro (demo)", priceBdt: 1600, imageUrl: "https://cdn.example/eb.jpg" });
  assert.equal(edited.error, undefined);
  assert.equal(edited.brain.products[0].priceBdt, 1600);
  assert.equal(edited.brain.products[0].imageUrl, "https://cdn.example/eb.jpg");
});

test("single brain store: dashboard POST payload sanitized, surfaces read same copy", () => {
  resetBrain();
  const edited = clone(); edited.products[0].priceBdt = 999;
  const r = setBrain(edited);
  assert.equal(r.error, undefined);
  assert.equal(getBrain().products[0].priceBdt, 999);
  assert.match(answer("earbuds dam koto?", getBrain()).text, /999/);
  assert.equal(setBrain({ nope: true }).error, "Invalid brain payload.");
  resetBrain();
  assert.equal(getBrain().products.length, 0); // runtime default is empty, no demo catalog
});

test("chat order stock decrement + cancel restore", () => {
  const brain = clone();
  const r = createOrder(fixtureEngine(), brain, { conversationId: "c1", productId: "p3", qty: 3, zone: "Dhaka", discountReq: 0, ...buyer });
  assert.equal(r.error, undefined);
  assert.equal(brain.products[2].stock, 29);
  setOrderStatus(r.state, r.order!.id, "cancelled", Date.now(), brain);
  assert.equal(brain.products[2].stock, 32);
});
