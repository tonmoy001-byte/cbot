import test from "node:test";
import assert from "node:assert/strict";
import { fixtureEngine } from "../src/lib/conversation";
import {
  BkashAdapter, ManualQrAdapter, checkLowBalance, confirmTopup, createTopup,
  expireTopups, expireTrial, failTopup, getPaymentConfig, invoiceFor,
  paymentHealth, usageCsv, validatePack, TOPUP_TTL_MS,
} from "../src/lib/billing";

const t0 = 1_700_000_000_000;

test("packs 1000/2000/5000/10000 + custom min 1000, terms gate, intent grants nothing", () => {
  assert.equal(validatePack(999) !== null, true);
  assert.equal(validatePack(100001) !== null, true);
  assert.equal(validatePack(1000), null);
  assert.match(createTopup(fixtureEngine(t0), 1000, "manual-qr", t0).error!, /Terms gate/);
  assert.equal(validatePack(10000), null);
  const r = createTopup(fixtureEngine(t0), 1000, "manual-qr", t0, { termsAccepted: true });
  assert.equal(r.topup!.credits, 1000);
  assert.equal(r.topup!.amountBdt, 1000);
  assert.equal(r.topup!.status, "pending");
  assert.equal(r.state.credits, 50);
  assert.equal(r.state.ledger.length, 0);
});

test("paid confirm grants once, duplicate callback idempotent", () => {
  const { state, topup } = createTopup(fixtureEngine(t0), 1000, "manual-qr", t0, { termsAccepted: true });
  const r1 = confirmTopup(state, topup!.id, { amountBdt: 1000, providerRef: "TRX1" }, t0 + 1000);
  assert.equal(r1.granted, true);
  assert.equal(r1.state.credits, 1050);
  assert.equal(r1.state.ledger[0].type, "topup");
  assert.equal(r1.state.ledger[0].balanceAfter, 1050);
  const r2 = confirmTopup(r1.state, topup!.id, { amountBdt: 1000, providerRef: "TRX1" }, t0 + 2000);
  assert.equal(r2.granted, false);
  assert.equal(r2.duplicate, true);
  assert.equal(r2.state.credits, 1050);
  assert.equal(r2.state.ledger.filter((l) => l.type === "topup").length, 1);
});

test("amount mismatch and missing reference rejected, no grant", () => {
  const { state, topup } = createTopup(fixtureEngine(t0), 1000, "manual-qr", t0, { termsAccepted: true });
  const bad = confirmTopup(state, topup!.id, { amountBdt: 200, providerRef: "TRX2" }, t0 + 1000);
  assert.equal(bad.granted, false);
  assert.match(bad.error!, /mismatch/);
  assert.equal(bad.state.credits, 50);
  const noRef = confirmTopup(state, topup!.id, { amountBdt: 1000, providerRef: " " }, t0 + 1000);
  assert.equal(noRef.granted, false);
  assert.equal(noRef.state.credits, 50);
});

test("expired and failed top-ups never grant", () => {
  const a = createTopup(fixtureEngine(t0), 1000, "manual-qr", t0, { termsAccepted: true });
  const late = confirmTopup(a.state, a.topup!.id, { amountBdt: 1000, providerRef: "X" }, t0 + TOPUP_TTL_MS + 1);
  assert.equal(late.granted, false);
  assert.equal(late.state.topups![0].status, "expired");
  assert.equal(late.state.credits, 50);
  const b = createTopup(fixtureEngine(t0), 1000, "bkash", t0, { termsAccepted: true });
  const failed = failTopup(b.state, b.topup!.id, "cancelled", t0 + 1000);
  const r = confirmTopup(failed, b.topup!.id, { amountBdt: 1000, providerRef: "X" }, t0 + 2000);
  assert.equal(r.granted, false);
  assert.equal(r.state.credits, 50);
  const swept = expireTopups(a.state, t0 + TOPUP_TTL_MS + 1);
  assert.equal(swept.topups![0].status, "expired");
});

test("trial expiry stops assistant, paid top-up reactivates", () => {
  const s = expireTrial({ ...fixtureEngine(t0), trialDaysLeft: 0 }, t0);
  assert.equal(s.assistantStopped, true);
  assert.equal(s.credits, 50);
  const { state, topup } = createTopup(s, 1000, "manual-qr", t0, { termsAccepted: true });
  const r = confirmTopup(state, topup!.id, { amountBdt: 1000, providerRef: "TRX9" }, t0 + 1000);
  assert.equal(r.granted, true);
  assert.equal(r.state.assistantStopped, false);
  assert.equal(r.state.hasPaidTopup, true);
  assert.equal(r.state.credits, 1050);
  const again = expireTrial({ ...r.state, trialDaysLeft: 0 }, t0 + 999999);
  assert.equal(again.assistantStopped, false);
});

test("low balance alert once, resets after top-up", () => {
  let s = checkLowBalance({ ...fixtureEngine(t0), credits: 15 }, t0);
  assert.equal(s.feed[0].kind, "notification");
  assert.match(s.feed[0].text, /Low balance/);
  const feedLen = s.feed.length;
  s = checkLowBalance(s, t0 + 1000);
  assert.equal(s.feed.length, feedLen);
  const { state, topup } = createTopup(s, 1000, "manual-qr", t0, { termsAccepted: true });
  const r = confirmTopup(state, topup!.id, { amountBdt: 1000, providerRef: "T" }, t0 + 1000);
  assert.equal(r.state.lowBalanceAlerted, false);
});

test("usage CSV signed deltas + escaping, invoice honest", () => {
  const { state, topup } = createTopup(fixtureEngine(t0), 1000, "manual-qr", t0, { termsAccepted: true });
  assert.match(invoiceFor(topup!).note, /Not paid yet/);
  const r = confirmTopup(state, topup!.id, { amountBdt: 1000, providerRef: 'A"B' }, t0 + 1000);
  const csv = usageCsv(r.state.ledger);
  assert.match(csv, /^date,type,credits_delta,balance_after,note,source,channel,ref_id,conversation_id,customer_id\n/);
  assert.match(csv, /"topup","1000","1050"/);
  assert.match(csv, /A""B/);
  const inv = invoiceFor(r.state.topups![0]);
  assert.equal(inv.status, "paid");
  assert.equal(inv.amountBdt, 1000);
});

test("bkash/manual not_configured without env, fetch never called", async () => {
  let calls = 0;
  const fetchFn = async () => { calls++; throw new Error("must not fetch"); };
  const cfg = getPaymentConfig({});
  const { topup } = createTopup(fixtureEngine(t0), 1000, "bkash", t0, { termsAccepted: true });
  const bkash = new BkashAdapter(cfg, fetchFn as never);
  assert.equal((await bkash.createPayment(topup!)).error, "not_configured");
  assert.equal((await bkash.verifyPayment(topup!, { paymentId: "p1" })).error, "not_configured");
  assert.equal(calls, 0);
  const manual = new ManualQrAdapter(cfg);
  assert.equal((await manual.createPayment(topup!)).error, "not_configured");
  const health = paymentHealth(cfg);
  assert.equal(health.bkash, "not_connected");
  assert.match(health.note, /no API credentials yet/);
});

test("bkash adapter injected fetch: create + verify amount/invoice", async () => {
  const cfg = getPaymentConfig({
    BKASH_MERCHANT_USERNAME: "u", BKASH_MERCHANT_PASSWORD: "p",
    BKASH_APP_KEY: "k", BKASH_APP_SECRET: "s", BKASH_CALLBACK_URL: "https://example.com/cb",
  });
  const { topup } = createTopup(fixtureEngine(t0), 1000, "bkash", t0, { termsAccepted: true });
  const okFetch = async (url: string) => ({
    ok: true, status: 200,
    json: async () => url.includes("/token/grant") ? { id_token: "tok" }
      : url.includes("/create") ? { paymentID: "pay1", bkashURL: "https://bkash.example/pay" }
      : { transactionStatus: "Completed", amount: "1000", trxID: "TRXBK", merchantInvoiceNumber: topup!.id },
  });
  const a = new BkashAdapter(cfg, okFetch as never);
  const created = await a.createPayment(topup!);
  assert.equal(created.ok, true);
  assert.equal(created.paymentId, "pay1");
  const v = await a.verifyPayment(topup!, { paymentId: "pay1" });
  assert.equal(v.ok, true);
  assert.equal(v.amountBdt, 1000);
  assert.equal(v.providerRef, "TRXBK");

  const wrongFetch = async (url: string) => ({
    ok: true, status: 200,
    json: async () => url.includes("/token/grant") ? { id_token: "tok" }
      : { transactionStatus: "Completed", amount: "500", trxID: "X", merchantInvoiceNumber: topup!.id },
  });
  const bad = await new BkashAdapter(cfg, wrongFetch as never).verifyPayment(topup!, { paymentId: "pay1" });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "amount_mismatch");
});
