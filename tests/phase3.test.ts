import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  Dedupe, MetaChannelAdapter, commentDecision, getMetaConfig, handleMetaEvent,
  metaHealth, parseWebhook, verifySignature, verifyWebhookChallenge, within24hWindow,
} from "../src/lib/meta";
import { fixtureEngine } from "../src/lib/conversation";
import { fixtureBrain } from "../src/lib/catalog";

const sign = (body: string, secret: string) => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");

test("webhook challenge: good token returns challenge, bad/missing fails closed", () => {
  assert.equal(verifyWebhookChallenge({ mode: "subscribe", token: "tok", challenge: "123" }, "tok"), "123");
  assert.equal(verifyWebhookChallenge({ mode: "subscribe", token: "wrong", challenge: "123" }, "tok"), null);
  assert.equal(verifyWebhookChallenge({ mode: "subscribe", token: "tok", challenge: "123" }, undefined), null);
  assert.equal(verifyWebhookChallenge({ mode: "unsubscribe", token: "tok", challenge: "123" }, "tok"), null);
});

test("signature: valid passes, bad/missing secret fails", () => {
  const body = JSON.stringify({ entry: [] });
  assert.equal(verifySignature(body, sign(body, "s3cret"), "s3cret"), true);
  assert.equal(verifySignature(body, sign(body, "other"), "s3cret"), false);
  assert.equal(verifySignature(body, null, "s3cret"), false);
  assert.equal(verifySignature(body, sign(body, "s3cret"), undefined), false);
  assert.equal(verifySignature(body + "x", sign(body, "s3cret"), "s3cret"), false);
});

test("parser: text, image, voice attachments, postback, comment", () => {
  const events = parseWebhook({ entry: [{ id: "page1", messaging: [
    { sender: { id: "u1" }, recipient: { id: "page1" }, timestamp: 1000, message: { mid: "m1", text: "earbuds dam koto?" } },
    { sender: { id: "u1" }, timestamp: 2000, message: { mid: "m2", attachments: [{ type: "image", payload: { url: "https://x/img" } }] } },
    { sender: { id: "u1" }, timestamp: 3000, message: { mid: "m3", attachments: [{ type: "audio", payload: { url: "https://x/a" } }] } },
    { sender: { id: "u1" }, timestamp: 4000, postback: { title: "Order", payload: "ORDER_EARBUDS" } },
    { sender: { id: "page1" }, timestamp: 5000, message: { mid: "m4", text: "echo", is_echo: true } },
  ], changes: [
    { field: "feed", value: { item: "comment", verb: "add", comment_id: "c1", post_id: "p1", message: "price koto?", from: { id: "u2" }, created_time: 1700000000 } },
  ] }] });
  assert.equal(events.length, 6);
  assert.equal(events[0].kind, "message"); assert.equal(events[0].text, "earbuds dam koto?");
  assert.equal(events[1].attachments[0].type, "image");
  assert.equal(events[2].attachments[0].type, "audio");
  assert.equal(events[3].kind, "postback"); assert.equal(events[3].postbackPayload, "ORDER_EARBUDS");
  assert.equal(events[4].isEcho, true);
  assert.equal(events[5].kind, "comment"); assert.equal(events[5].commentText, "price koto?");
});

test("dedupe: second same provider id is duplicate", () => {
  const d = new Dedupe();
  assert.equal(d.check("m1"), false);
  assert.equal(d.check("m1"), true);
  assert.equal(d.check("m2"), false);
  assert.equal(d.check(undefined), false);
});

test("24h window: inside allowed, expired blocked in adapter", async () => {
  const now = Date.now();
  assert.equal(within24hWindow(now - 60_000, now), true);
  assert.equal(within24hWindow(now - 25 * 3600_000, now), false);
  let called = false;
  const adapter = new MetaChannelAdapter(getMetaConfig({ PAGE_ACCESS_TOKEN: "t" }), async () => { called = true; return { ok: true, status: 200, json: async () => ({}) }; });
  const r = await adapter.sendText("u1", "hi", now - 25 * 3600_000);
  assert.equal(r.ok, false); assert.equal(r.error, "window_expired"); assert.equal(called, false);
});

test("not_configured: no token, fetch never called, health honest", async () => {
  let called = false;
  const adapter = new MetaChannelAdapter(getMetaConfig({}), async () => { called = true; return { ok: true, status: 200, json: async () => ({}) }; });
  for (const r of [await adapter.sendText("u1", "hi"), await adapter.sendCards("u1", [{ title: "x" }]),
    await adapter.sendQuickReplies("u1", "hi", [{ title: "Order", payload: "O" }]),
    await adapter.replyToComment("c1", "hi"), await adapter.hideComment("c1"), await adapter.privateReply("c1", "hi")]) {
    assert.equal(r.ok, false); assert.equal(r.error, "not_configured");
  }
  assert.equal(called, false);
  assert.equal(metaHealth(getMetaConfig({})).status, "not_connected");
});

test("graph send with token uses injected fetch, returns provider id", async () => {
  const seen: string[] = [];
  const adapter = new MetaChannelAdapter(getMetaConfig({ PAGE_ACCESS_TOKEN: "t" }), async (url) => { seen.push(url); return { ok: true, status: 200, json: async () => ({ message_id: "mid.1" }) }; });
  const r = await adapter.sendText("u1", "hello", Date.now());
  assert.equal(r.ok, true); assert.equal(r.providerMessageId, "mid.1");
  assert.match(seen[0], /graph\.facebook\.com\/v21\.0\/me\/messages/);
});

test("comment decisions: keyword private, spam hide, else auto-reply", () => {
  assert.equal(commentDecision("price koto bhai?"), "private-reply");
  assert.equal(commentDecision("দাম কত?"), "private-reply");
  assert.equal(commentDecision("best casino spam here"), "hide");
  assert.equal(commentDecision("nice product!"), "auto-reply");
});

test("handler: message wires into engine, reply attempt not_configured, duplicate + echo ignored", async () => {
  const adapter = new MetaChannelAdapter(getMetaConfig({}));
  const dedupe = new Dedupe();
  const ev = parseWebhook({ entry: [{ id: "page1", messaging: [
    { sender: { id: "u99" }, timestamp: Date.now(), message: { mid: "mm1", text: "earbuds dam koto?" } },
  ] }] })[0];
  const r = await handleMetaEvent(ev, { engine: fixtureEngine(), brain: fixtureBrain, adapter, dedupe, flushNow: true });
  assert.equal(r.action, "reply_not_configured");
  const conv = r.engine.conversations.find((c) => c.id === "meta-u99");
  assert.ok(conv?.messages.some((m) => m.from === "cbot" && m.text.includes("1,450")));
  const dup = await handleMetaEvent(ev, { engine: r.engine, brain: fixtureBrain, adapter, dedupe, flushNow: true });
  assert.equal(dup.action, "duplicate_ignored");
  const echo = await handleMetaEvent({ ...ev, providerMessageId: "mm2", isEcho: true }, { engine: r.engine, brain: fixtureBrain, adapter, dedupe, flushNow: true });
  assert.equal(echo.action, "ignored_echo");
  const comment = parseWebhook({ entry: [{ id: "page1", changes: [
    { field: "feed", value: { item: "comment", verb: "add", comment_id: "c9", message: "order korte chai", from: { id: "u2" } } },
  ] }] })[0];
  // No engagement scopes/token: comment action fails honestly, no lead
  // is captured from a private reply that never sent.
  let leads = 0;
  const cr = await handleMetaEvent(comment, { engine: r.engine, adapter, dedupe, onLead: () => { leads++; } });
  assert.equal(cr.action, "comment_private-reply_failed_not_configured");
  assert.equal(cr.send?.error, "not_configured");
  assert.equal(cr.lead, undefined);
  assert.equal(leads, 0);
});

test("handler sequence: hi then earbuds both reply, no handover lock", async () => {
  const sent: string[] = [];
  const adapter = new MetaChannelAdapter(getMetaConfig({ PAGE_ACCESS_TOKEN: "t" }), async (_url, init) => {
    const msg = JSON.parse(init.body).message;
    sent.push(msg.text ?? msg.attachment?.payload?.elements?.map((e: { title: string; subtitle: string }) => `${e.title} ${e.subtitle}`).join(" | ") ?? "");
    return { ok: true, status: 200, json: async () => ({ message_id: `mid.${sent.length}` }) };
  });
  const dedupe = new Dedupe();
  const mk = (mid: string, text: string) => parseWebhook({ entry: [{ id: "page1", messaging: [
    { sender: { id: "u100" }, timestamp: Date.now(), message: { mid, text } },
  ] }] })[0];
  let r = await handleMetaEvent(mk("s1", "hi"), { engine: fixtureEngine(), brain: fixtureBrain, adapter, dedupe, flushNow: true });
  assert.equal(r.action, "replied");
  r = await handleMetaEvent(mk("s2", "hi, earbuds dam koto"), { engine: r.engine, brain: fixtureBrain, adapter, dedupe, flushNow: true });
  assert.equal(r.action, "replied");
  // First "hi" = free welcome sequence (greeting, best sellers, cards, categories);
  // earbuds = grounded text + product card. Welcome only once.
  assert.equal(sent.length, 6);
  assert.match(sent[0], /cbot AI/);
  assert.match(sent[4], /৳1,450, stock 18/);
  assert.match(sent[5], /Wireless earbuds/);
  assert.equal(r.engine.conversations.find((c) => c.id === "meta-u100")!.mode, "ai");
});
