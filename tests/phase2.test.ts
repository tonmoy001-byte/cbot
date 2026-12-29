import test from "node:test";
import assert from "node:assert/strict";
import { fixtureBrain } from "../src/lib/catalog";
import { autoRevert, createOrder, flushBatch, receiveMessage, fixtureEngine, setMode, BATCH_MS } from "../src/lib/conversation";

const t0 = 1_700_000_000_000;
test("batching groups messages, one reply, charged once", () => {
  let s = fixtureEngine(t0);
  s = receiveMessage(s, "c1", "earbuds ache?", t0);
  s = receiveMessage(s, "c1", "dam koto?", t0 + 5000);
  const conv = s.conversations.find((c) => c.id === "c1")!;
  assert.equal(conv.pendingIds.length, 2);
  assert.equal(conv.batchDueAt, t0 + 5000 + BATCH_MS);
  const before = s.credits;
  s = flushBatch(s, fixtureBrain, "c1", t0 + 20000);
  assert.equal(s.credits, before - 1);
  assert.equal(s.ledger[0].credits, 1);
  assert.match(s.ledger[0].note, /2 message/);
  assert.equal(s.conversations.find((c) => c.id === "c1")!.pendingIds.length, 0);
});
test("saved reply free, 0 credit", () => {
  let s = fixtureEngine(t0);
  s = receiveMessage(s, "c1", "delivery time koto?", t0);
  s = flushBatch(s, fixtureBrain, "c1", t0 + BATCH_MS);
  assert.equal(s.credits, 50);
  assert.equal(s.ledger[0].type, "saved-reply");
  assert.equal(s.ledger[0].credits, 0);
});
test("failed AI job no charge", () => {
  let s = fixtureEngine(t0);
  s = receiveMessage(s, "c1", "earbuds dam koto?", t0);
  s = flushBatch(s, fixtureBrain, "c1", t0 + BATCH_MS, { failAi: true });
  assert.equal(s.credits, 50);
  assert.equal(s.ledger[0].type, "failed-ai");
  assert.equal(s.conversations.find((c) => c.id === "c1")!.status, "needs-you");
});
test("stopped assistant no reply no charge", () => {
  let s = { ...fixtureEngine(t0), assistantStopped: true };
  s = receiveMessage(s, "c1", "earbuds dam koto?", t0);
  const msgs = s.conversations.find((c) => c.id === "c1")!.messages.length;
  s = flushBatch(s, fixtureBrain, "c1", t0 + BATCH_MS);
  assert.equal(s.credits, 50);
  assert.equal(s.ledger.length, 0);
  const after = s.conversations.find((c) => c.id === "c1")!;
  assert.ok(!after.messages.slice(msgs).some((m) => m.from === "cbot"));
  assert.equal(after.status, "needs-you");
});
test("screenshot flow: hi replies, earbuds replies, unknown does not lock", () => {
  let s = fixtureEngine(t0);
  s = receiveMessage(s, "c1", "hi", t0);
  s = flushBatch(s, fixtureBrain, "c1", t0 + BATCH_MS);
  let conv = s.conversations.find((c) => c.id === "c1")!;
  assert.equal(conv.mode, "ai");
  assert.match(conv.messages.at(-1)!.text, /cbot AI assistant/);
  s = receiveMessage(s, "c1", "hi, earbuds dam koto", t0 + 30000);
  s = flushBatch(s, fixtureBrain, "c1", t0 + 45000);
  conv = s.conversations.find((c) => c.id === "c1")!;
  assert.equal(conv.mode, "ai");
  assert.match(conv.messages.at(-1)!.text, /৳1,450, stock 18/);
});
test("unknown then hi still replies; repeated unknown hands over", () => {
  let s = fixtureEngine(t0);
  s = receiveMessage(s, "c1", "iPhone price koto?", t0);
  s = flushBatch(s, fixtureBrain, "c1", t0 + BATCH_MS);
  let conv = s.conversations.find((c) => c.id === "c1")!;
  assert.equal(conv.mode, "ai"); assert.equal(conv.unknownCount, 1);
  s = receiveMessage(s, "c1", "hi", t0 + 30000);
  s = flushBatch(s, fixtureBrain, "c1", t0 + 45000);
  conv = s.conversations.find((c) => c.id === "c1")!;
  assert.equal(conv.mode, "ai"); assert.equal(conv.unknownCount, 0);
  assert.match(conv.messages.at(-1)!.text, /cbot AI assistant/);

  s = receiveMessage(s, "c1", "kichu ekta chai", t0 + 60000);
  s = flushBatch(s, fixtureBrain, "c1", t0 + 75000);
  s = receiveMessage(s, "c1", "bujhlam na xyz", t0 + 90000);
  s = flushBatch(s, fixtureBrain, "c1", t0 + 105000);
  conv = s.conversations.find((c) => c.id === "c1")!;
  assert.equal(conv.mode, "human");
  assert.match(conv.messages.at(-1)!.text, /handover/);
});
test("explicit human mode stops AI", () => {
  let s = fixtureEngine(t0);
  s = receiveMessage(s, "c1", "human er sathe kotha bolbo", t0);
  s = flushBatch(s, fixtureBrain, "c1", t0 + BATCH_MS);
  let conv = s.conversations.find((c) => c.id === "c1")!;
  assert.equal(conv.mode, "human"); assert.ok(conv.autoRevertAt);
  const credits = s.credits;
  s = receiveMessage(s, "c1", "earbuds dam koto?", t0 + 30000);
  s = flushBatch(s, fixtureBrain, "c1", t0 + 45000);
  assert.equal(s.credits, credits);
  conv = s.conversations.find((c) => c.id === "c1")!;
  assert.ok(!conv.messages.at(-1)!.text.includes("1,450"));
});
test("auto-revert returns to AI after timer", () => {
  let s = setMode(fixtureEngine(t0), "c1", "human", t0, 30);
  s = autoRevert(s, t0 + 29 * 60000);
  assert.equal(s.conversations.find((c) => c.id === "c1")!.mode, "human");
  s = autoRevert(s, t0 + 31 * 60000);
  assert.equal(s.conversations.find((c) => c.id === "c1")!.mode, "ai");
});
test("order total + discount cap in code, validation", () => {
  const s = fixtureEngine(t0);
  const ok = createOrder(s, fixtureBrain, { conversationId: "c1", productId: "p1", qty: 1, zone: "Dhaka", discountReq: 500, name: "Rahim", phone: "01712345678", address: "Mirpur, Dhaka" }, t0);
  assert.equal(ok.order!.discount, 100);
  assert.equal(ok.order!.total, 1410);
  assert.equal(ok.state.orders.length, 1);
  const badPhone = createOrder(s, fixtureBrain, { conversationId: "c1", productId: "p1", qty: 1, zone: "Dhaka", discountReq: 0, name: "Rahim", phone: "123", address: "Mirpur" }, t0);
  assert.ok(badPhone.error);
  const noStock = createOrder(s, fixtureBrain, { conversationId: "c1", productId: "p2", qty: 1, zone: "Dhaka", discountReq: 0, name: "Rahim", phone: "01712345678", address: "Mirpur" }, t0);
  assert.match(noStock.error!, /Stock 0/);
});
