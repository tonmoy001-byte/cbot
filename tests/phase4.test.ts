import { test } from "node:test";
import assert from "node:assert/strict";
import { fixtureBrain } from "../src/lib/catalog";
import { fixtureEngine } from "../src/lib/conversation";
import {
  HttpMediaAdapters, MockMediaAdapters, decidePhotoMatch, downloadAttachment,
  getMediaConfig, mediaHealth, parseOrderFromTranscript, processPhoto, processVoice,
  validateAttachmentUrl,
} from "../src/lib/media";

const mock = new MockMediaAdapters();
const conv = (s: ReturnType<typeof fixtureEngine>, id = "c1") => s.conversations.find((c) => c.id === id)!;

test("photo match: above threshold grounded reply + card, 2 credits in ledger", async () => {
  const s0 = fixtureEngine();
  const r = await processPhoto(s0, fixtureBrain, "c1", { mockLabel: "earbuds photo" }, mock.vision);
  assert.equal(r.action, "photo_matched");
  assert.equal(r.card?.title, "Wireless earbuds (demo)");
  assert.match(r.card!.subtitle, /1,450/);
  assert.equal(r.state.credits, s0.credits - 2);
  const line = r.state.ledger[0];
  assert.equal(line.type, "photo-match"); assert.equal(line.credits, 2); assert.equal(line.balanceAfter, r.state.credits);
  assert.ok(conv(r.state).messages.some((m) => m.from === "cbot" && m.text.includes("1,450") && m.meta?.includes("mock")));
});

test("photo low-confidence + unknown: handover, no product/price invented", async () => {
  for (const label of ["blurry photo", "unknown shoe photo"]) {
    const r = await processPhoto(fixtureEngine(), fixtureBrain, "c1", { mockLabel: label }, mock.vision);
    assert.equal(r.action, "photo_handover", label);
    const reply = conv(r.state).messages.filter((m) => m.from === "cbot").at(-1)!;
    assert.ok(!/৳\d/.test(reply.text), label);
    assert.ok(!reply.text.toLowerCase().includes("earbuds"), label);
    assert.equal(conv(r.state).mode, "human");
  }
  assert.equal(decidePhotoMatch([{ productId: "p1", confidence: 0.9 }, { productId: "p3", confidence: 0.85 }], fixtureBrain).decision, "handover");
  assert.equal(decidePhotoMatch([{ productId: "nope", confidence: 0.99 }], fixtureBrain).decision, "handover");
  assert.equal(decidePhotoMatch([], fixtureBrain).reason, "no-candidate");
});

test("photo/voice failed + not_configured: 0 charge, handover, fetch never called", async () => {
  const s0 = fixtureEngine();
  const fail = await processPhoto(s0, fixtureBrain, "c1", { mockLabel: "fail photo" }, mock.vision);
  assert.equal(fail.state.credits, s0.credits);
  assert.equal(fail.state.ledger[0].type, "media-failed"); assert.equal(fail.state.ledger[0].credits, 0);

  let called = false;
  const http = new HttpMediaAdapters(getMediaConfig({}), async () => { called = true; return { ok: true, status: 200, json: async () => ({}) }; });
  const ncPhoto = await processPhoto(fixtureEngine(), fixtureBrain, "c1", { url: "https://scontent.xx.fbcdn.net/a.jpg" }, http.vision);
  assert.equal(ncPhoto.action, "photo_not_configured"); assert.equal(ncPhoto.state.credits, 50);
  const ncVoice = await processVoice(fixtureEngine(), fixtureBrain, "c1", { url: "https://scontent.xx.fbcdn.net/a.ogg" }, http.stt);
  assert.equal(ncVoice.action, "voice_not_configured"); assert.equal(ncVoice.state.credits, 50);
  const emb = await http.embeddings.embed(["earbuds"]);
  assert.equal(emb.ok, false); assert.equal(emb.error, "not_configured");
  assert.equal(called, false);
  assert.equal(mediaHealth(getMediaConfig({})).status, "not_connected");
});

test("voice transcript -> grounded text reply, 3 credits, no TTS", async () => {
  const s0 = fixtureEngine();
  const r = await processVoice(s0, fixtureBrain, "c1", { mockLabel: "voice price" }, mock.stt);
  assert.equal(r.action, "voice_replied");
  assert.match(r.transcript!, /earbuds dam koto/);
  assert.equal(r.state.credits, s0.credits - 3);
  assert.equal(r.state.ledger[0].type, "voice-note"); assert.equal(r.state.ledger[0].credits, 3);
  const reply = conv(r.state).messages.filter((m) => m.from === "cbot").at(-1)!;
  assert.ok(reply.text.includes("1,450")); assert.match(reply.meta!, /no TTS/);
  assert.ok(conv(r.state).messages.some((m) => m.text.includes("Transcript (mock STT)")));
});

test("voice transcript full order: order created with code totals, charged once", async () => {
  const s0 = fixtureEngine();
  const r = await processVoice(s0, fixtureBrain, "c1", { mockLabel: "voice order" }, mock.stt);
  assert.equal(r.action, "voice_order");
  assert.equal(r.state.orders.length, 1);
  assert.equal(r.state.orders[0].total, 1450 + 60);
  assert.equal(r.state.orders[0].phone, "01712345678");
  assert.equal(r.state.credits, s0.credits - 3);
  assert.equal(parseOrderFromTranscript("earbuds dam koto?", fixtureBrain), null);
});

test("voice failed/stopped/human: no charge", async () => {
  const fail = await processVoice(fixtureEngine(), fixtureBrain, "c1", { mockLabel: "voice fail" }, mock.stt);
  assert.equal(fail.state.credits, 50); assert.equal(fail.state.ledger[0].credits, 0);
  const stopped = await processPhoto({ ...fixtureEngine(), assistantStopped: true }, fixtureBrain, "c1", { mockLabel: "earbuds" }, mock.vision);
  assert.equal(stopped.action, "photo_blocked_no_charge"); assert.equal(stopped.state.credits, 50);
  const human = await processVoice(fixtureEngine(), fixtureBrain, "c2", { mockLabel: "voice price" }, mock.stt);
  assert.equal(human.action, "voice_blocked_no_charge"); assert.equal(human.state.credits, 50);
});

test("configurable pricing + threshold from env", async () => {
  const cfg = getMediaConfig({ MEDIA_PHOTO_CREDITS: "5", MEDIA_VOICE_CREDITS: "7", MEDIA_MATCH_THRESHOLD: "0.95" });
  assert.equal(cfg.photoCredits, 5); assert.equal(cfg.voiceCredits, 7); assert.equal(cfg.matchThreshold, 0.95);
  const r = await processPhoto(fixtureEngine(), fixtureBrain, "c1", { mockLabel: "earbuds" }, mock.vision, cfg);
  assert.equal(r.action, "photo_handover"); // mock 0.93 < 0.95 threshold
  assert.equal(r.state.credits, 45);
});

test("SSRF guard: Meta CDN allowed, everything else blocked", () => {
  assert.equal(validateAttachmentUrl("https://scontent.fdac1-1.fna.fbcdn.net/v/photo.jpg").ok, true);
  assert.equal(validateAttachmentUrl("https://lookaside.fbsbx.com/messenger/photo").ok, true);
  for (const bad of [
    "http://scontent.xx.fbcdn.net/a.jpg",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost:3000/admin",
    "https://evil.com/a.jpg",
    "https://fbcdn.net.evil.com/a.jpg",
    "https://user:pass@scontent.xx.fbcdn.net/a.jpg",
    "https://scontent.xx.fbcdn.net:8443/a.jpg",
    "not a url",
  ]) assert.equal(validateAttachmentUrl(bad).ok, false, bad);
});

test("download guard: type + size caps, blocked URL never fetched", async () => {
  let called = false;
  const fetchFn = (type: string, size: number) => async () => {
    called = true;
    return { ok: true, status: 200, headers: { get: (n: string) => n === "content-type" ? type : String(size) },
      arrayBuffer: async () => new ArrayBuffer(Math.min(size, 1024)) };
  };
  const good = await downloadAttachment("https://scontent.xx.fbcdn.net/a.jpg", "photo", fetchFn("image/jpeg", 500));
  assert.equal(good.ok, true); assert.equal(good.contentType, "image/jpeg");
  const badType = await downloadAttachment("https://scontent.xx.fbcdn.net/a.jpg", "photo", fetchFn("text/html", 500));
  assert.equal(badType.error, "bad_type");
  const tooBig = await downloadAttachment("https://scontent.xx.fbcdn.net/a.ogg", "voice", fetchFn("audio/ogg", 30 * 1024 * 1024));
  assert.equal(tooBig.error, "too_large");
  called = false;
  const blocked = await downloadAttachment("https://evil.com/a.jpg", "photo", fetchFn("image/jpeg", 10));
  assert.equal(blocked.error, "blocked_url"); assert.equal(called, false);
});

test("http adapters with keys use injected fetch and validate candidates", async () => {
  const cfg = getMediaConfig({ MODEL_PROVIDER_API_KEY: "test-key", VISION_MODEL: "v1", STT_MODEL: "s1", EMBEDDING_MODEL: "e1" });
  const http = new HttpMediaAdapters(cfg, async (url) => ({
    ok: true, status: 200,
    json: async () => url.includes("chat/completions")
      ? { choices: [{ message: { content: JSON.stringify({ candidates: [{ productId: "p1", confidence: 0.9 }, { productId: "ghost", confidence: 0.99 }] }) } }] }
      : url.includes("transcriptions") ? { text: "earbuds dam koto?", language: "bn" }
      : { data: [{ embedding: [0.1, 0.2] }] },
  }));
  const photo = await http.vision.matchPhoto({ url: "https://scontent.xx.fbcdn.net/a.jpg" }, fixtureBrain);
  assert.equal(photo.ok, true); assert.deepEqual(photo.candidates, [{ productId: "p1", confidence: 0.9 }]);
  const voice = await http.stt.transcribe({ bytes: new Uint8Array([1, 2]), contentType: "audio/ogg" });
  assert.equal(voice.transcript, "earbuds dam koto?");
  const emb = await http.embeddings.embed(["earbuds"]);
  assert.deepEqual(emb.vectors, [[0.1, 0.2]]);
});
