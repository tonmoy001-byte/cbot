import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { fixtureBrain } from "../src/lib/catalog";
import { getModelConfig, modelConfigured, modelReply, modelReplySafe } from "../src/lib/model";
import { rateLimit, readJson, resetRateLimits } from "../src/lib/http-guard";
import { publicBrain } from "../src/lib/brain-store";
import { verifySignedRequest } from "../src/lib/meta";
import { validPassword } from "../src/lib/auth";

test("model config: provider bases, no key = not configured, fetch never called", async () => {
  const c = getModelConfig({ MODEL_PROVIDER: "openrouter", MODEL_NAME: "google/gemini-2.5-flash-lite" });
  assert.equal(c.baseUrl, "https://openrouter.ai/api/v1");
  assert.equal(modelConfigured(c), false);
  let called = false;
  const r = await modelReply({ brain: fixtureBrain, customerText: "dam koto", fallbackText: "৳1,450" }, c,
    async () => { called = true; throw new Error("must not call"); });
  assert.equal(r.ok, false); assert.equal(called, false);
  assert.equal(getModelConfig({ MODEL_PROVIDER: "google" }).baseUrl,
    "https://generativelanguage.googleapis.com/v1beta/openai");
});

test("model reply: grounded wording accepted, invented price/link rejected", async () => {
  const cfg = getModelConfig({ MODEL_PROVIDER: "openrouter", MODEL_NAME: "m", MODEL_PROVIDER_API_KEY: "k" });
  const okFetch = async () => ({ ok: true, status: 200, json: async () => ({
    choices: [{ message: { content: "Hya bhai, earbuds ache, dam ৳1,450. Order korte name, phone, address din." } }],
    usage: { prompt_tokens: 100, completion_tokens: 20 } }) });
  const ok = await modelReply({ brain: fixtureBrain, customerText: "earbuds dam koto", fallbackText: "Wireless earbuds — ৳1,450, stock 18." }, cfg, okFetch);
  assert.equal(ok.ok, true);
  const badFetch = async () => ({ ok: true, status: 200, json: async () => ({
    choices: [{ message: { content: "Special price ৳999 only today! https://evil.example" } }] }) });
  const bad = await modelReply({ brain: fixtureBrain, customerText: "earbuds dam koto", fallbackText: "৳1,450" }, cfg, badFetch);
  assert.equal(bad.ok, false);
  assert.equal(modelReplySafe("Dam ৳1,450, stock 18", "price 1450 stock 18", "dam?", "৳1,450"), true);
});

test("rate limit + body cap", async () => {
  resetRateLimits();
  assert.equal(rateLimit("t", 2, 60_000, 1000).allowed, true);
  assert.equal(rateLimit("t", 2, 60_000, 1001).allowed, true);
  const third = rateLimit("t", 2, 60_000, 1002);
  assert.equal(third.allowed, false); assert.ok(third.retryAfterSec > 0);
  assert.equal(rateLimit("t", 2, 60_000, 61_001).allowed, true);
  const big = new Request("http://x/", { method: "POST", body: JSON.stringify({ a: "x".repeat(100) }) });
  assert.equal(await readJson(big, 10), null);
  const good = new Request("http://x/", { method: "POST", body: JSON.stringify({ a: 1 }) });
  assert.deepEqual(await readJson(good, 100), { a: 1 });
});

test("public brain strips private data, keeps catalog", () => {
  const brain = { ...fixtureBrain, bannedPhones: ["01700000000"],
    leads: [{ id: "lead-test", kind: "stock-notify" as const, phone: "01700000001", at: 1, status: "captured-demo" as const }] };
  const pub = publicBrain(brain);
  assert.equal(pub.products.length, fixtureBrain.products.length);
  assert.deepEqual(pub.knowledge, []); assert.deepEqual(pub.savedReplies, []);
  assert.deepEqual(pub.bannedPhones, []); assert.deepEqual(pub.leads, []);
  assert.equal(pub.offers[0].code, "");
});

test("meta signed_request verification fail-closed", () => {
  const payload = Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", user_id: "12345" })).toString("base64url");
  const sig = createHmac("sha256", "secret").update(payload).digest("base64url");
  assert.deepEqual(verifySignedRequest(`${sig}.${payload}`, "secret"), { userId: "12345" });
  assert.equal(verifySignedRequest(`${sig}.${payload}`, "wrong"), null);
  assert.equal(verifySignedRequest("garbage", "secret"), null);
  assert.equal(verifySignedRequest(`${sig}.${payload}`, undefined), null);
});

test("password minimum 10", () => {
  assert.equal(validPassword("123456789"), false);
  assert.equal(validPassword("1234567890"), true);
});
