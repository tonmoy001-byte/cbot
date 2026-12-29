import assert from "node:assert/strict";
import test from "node:test";
import { addUnknown, callCostEstimateBdt, callQueues, canCall, commentAction, fixReplySuggestion, landingConfig, resolveUnknown, savedCandidates, savedMatch, savedReplyGuard, specialOfferAllowed, teachUnknown } from "../src/lib/gaps";

const base = { keywordPrivate: ["price"], hideWords: ["spam"] };
test("comment per-post off wins, block/delete/hide precedence, DM lead", () => {
  assert.equal(commentAction("price?", base, { postId: "1", enabled: false }).action, "off");
  assert.equal(commentAction("casino price", base, { postId: "1", enabled: true, blockWords: ["casino"] }).action, "block");
  assert.equal(commentAction("bad price", base, { postId: "1", enabled: true, deleteWords: ["bad"] }).action, "delete");
  assert.equal(commentAction("spam price", base).action, "hide");
  const lead = commentAction("dam koto?", base);
  assert.equal(lead.action, "private-reply"); assert.equal(lead.leadIntent, true);
  assert.equal(fixReplySuggestion("a", "b").autoPublish, false);
});
test("call queues, cost estimate, permission — no fake call", () => {
  const now = new Date("2026-12-28T10:00:00").getTime();
  const q = callQueues([
    { id: "1", customer: "A", phone: "01700000000", reason: "callback", dueAt: now, promisedAt: now + 3600_000, createdAt: now },
    { id: "2", customer: "B", phone: "01700000001", reason: "order-confirm", dueAt: now, createdAt: now },
    { id: "3", customer: "C", phone: "01700000002", reason: "follow-up", dueAt: now - 5 * 86400_000, createdAt: now },
  ], now);
  assert.equal(q.callbacks.length, 1); assert.equal(q.today.length, 1); assert.equal(q.old.length, 1);
  assert.equal(callCostEstimateBdt("order-confirm", 9), 2);
  assert.equal(callCostEstimateBdt("callback", 2.2), 3);
  assert.equal(canCall("viewer", true), false); assert.equal(canCall("caller", true), true);
});
test("unknown queue dedupe/teach/resolve only after draft", () => {
  let items = addUnknown([], "Warranty ache?", 1);
  items = addUnknown(items, "warranty ache?", 2);
  assert.equal(items.length, 1); assert.equal(items[0].count, 2);
  items = resolveUnknown(items, items[0].key);
  assert.equal(items[0].status, "open");
  items = teachUnknown(items, items[0].key, "7 din replacement");
  items = resolveUnknown(items, items[0].key);
  assert.equal(items[0].status, "resolved");
});
test("saved reply limits/variables/conflict/candidates", () => {
  assert.equal(savedReplyGuard({ scope: "shared", existing: 300, messages: 1, products: 1, template: "hi", variables: {} }).ok, false);
  assert.equal(savedReplyGuard({ scope: "personal", existing: 0, messages: 1, products: 11, template: "hi", variables: {} }).ok, false);
  const missing = savedReplyGuard({ scope: "shared", existing: 0, messages: 1, products: 1, template: "Hi {{name}}", variables: {} });
  assert.equal(missing.ok, false); assert.equal(missing.rendered, null);
  assert.equal(savedReplyGuard({ scope: "shared", existing: 0, messages: 1, products: 1, template: "Hi {{name}}", variables: { name: "Rahim" } }).rendered, "Hi Rahim");
  assert.equal(savedMatch("delivery time koto", [{ trigger: "delivery" }, { trigger: "delivery time" }]).status, "conflict");
  assert.equal(savedCandidates(["a", "a", "a", "b"])[0].status, "needs_owner_approval");
});
test("special offer gate + landing config", () => {
  assert.equal(specialOfferAllowed("DEMO-001", ["demo-001"]), true);
  assert.equal(specialOfferAllowed("DEMO-002", ["DEMO-001"]), false);
  assert.equal(landingConfig({ slug: "Earbuds Offer!", headline: "Earbuds", productId: "p1" }).path, "/landing/earbuds-offer");
  assert.equal(landingConfig({ slug: "", headline: "", productId: "" }).ok, false);
});
