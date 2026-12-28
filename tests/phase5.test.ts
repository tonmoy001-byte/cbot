import test from "node:test";
import assert from "node:assert/strict";
import { seedEngine } from "../src/lib/conversation";
import {
  BkashAdapter, ManualQrAdapter, checkLowBalance, confirmTopup, createTopup,
  expireTopups, expireTrial, failTopup, getPaymentConfig, invoiceFor,
  paymentHealth, usageCsv, validatePack, TOPUP_TTL_MS,
} from "../src/lib/billing";

const t0 = 1_700_000_000_000;

test("packs 200-10000, 1 credit = 1 BDT, intent grants nothing", () => {
  assert.equal(validatePack(199) !== null, true);
  assert.equal(validatePack(10001) !== null, true);
  assert.equal(validatePack(200), null);
  assert.equal(validatePack(10000), null);
  const r = createTopup(seedEngine(t0), 500, "manual-qr", t0);
  assert.equal(r.topup!.credits, 500);
  assert.equal(r.topup!.amountBdt, 500);
  assert.equal(r.topup!.status, "pending");
  assert.equal(r.state.credits, 50);
  assert.equal(r.state.ledger.length, 0);
});

test("paid confirm grants once, duplicate callback idempotent", () => {
  const { state, topup } = createTopup(seedEngine(t0), 500, "manual-qr", t0);
  const r1 = confirmTopup(state, topup!.id, { amountBdt: 500, providerRef: "TRX1" }, t0 + 1000);
  assert.equal(r1.granted, true);
  assert.equal(r1.state.credits, 550);
  assert.equal(r1.state.ledger[0].type, "topup");
  assert.equal(r1.state.ledger[0].balanceAfter, 550);
  const r2 = confirmTopup(r1.state, topup!.id, { amountBdt: 500, providerRef: "TRX1" }, t0 + 2000);
  assert.equal(r2.granted, false);
  assert.equal(r2.duplicate, true);
  assert.equal(r2.state.credits, 550);
  assert.equal(r2.state.ledger.filter((l) => l.type === "topup").length, 1);
});

test("amount mismatch and missing reference rejected, no grant", () => {
  const { state, topup } = createTopup(seedEngine(t0), 500, "manual-qr", t0);
  const bad = confirmTopup(state, topup!.id, { amountBdt: 200, providerRef: "TRX2" }, t0 + 1000);
  assert.equal(bad.granted, false);
  assert.match(bad.error!, /mismatch/);
  assert.equal(bad.state.credits, 50);
  const noRef = confirmTopup(state, topup!.id, { amountBdt: 500, providerRef: " " }, t0 + 1000);
  assert.equal(noRef.granted, false);
  assert.equal(noRef.state.credits, 50);
});

test("expired and failed top-ups never grant", () => {
  const a = createTopup(seedEngine(t0), 200, "manual-qr", t0);
  const late = confirmTopup(a.state, a.topup!.id, { amountBdt: 200, providerRef: "X" }, t0 + TOPUP_TTL_MS + 1);
  assert.equal(late.granted, false);
  assert.equal(late.state.topups![0].status, "expired");
  assert.equal(late.state.credits, 50);
  const b = createTopup(seedEngine(t0), 200, "bkash", t0);
  const failed = failTopup(b.state, b.topup!.id, "cancelled", t0 + 1000);
  const r = confirmTopup(failed, b.topup!.id, { amountBdt: 200, providerRef: "X" }, t0 + 2000);
  assert.equal(r.granted, false);
  assert.equal(r.state.credits, 50);
  const swept = expireTopups(a.state, t0 + TOPUP_TTL_MS + 1);
  assert.equal(swept.topups![0].status, "expired");
});

test("trial expiry stops assistant, paid top-up reactivates", () => {
  const s = expireTrial({ ...seedEngine(t0), trialDaysLeft: 0 }, t0);
  assert.equal(s.assistantStopped, true);
  assert.equal(s.credits, 50);
  const { state, topup } = createTopup(s, 200, "manual-qr", t0);
  const r = confirmTopup(state, topup!.id, { amountBdt: 200, providerRef: "TRX9" }, t0 + 1000);
  assert.equal(r.granted, true);
  assert.equal(r.state.assistantStopped, false);
  assert.equal(r.state.hasPaidTopup, true);
  assert.equal(r.state.credits, 250);
  const again = expireTrial({ ...r.state, trialDaysLeft: 0 }, t0 + 999999);
  assert.equal(again.assistantStopped, false);
});

test("low balance alert once, resets after top-up", () => {
  let s = checkLowBalance({ ...seedEngine(t0), credits: 15 }, t0);
  assert.equal(s.feed[0].kind, "notification");
  assert.match(s.feed[0].text, /Low balance/);
  const feedLen = s.feed.length;
  s = checkLowBalance(s, t0 + 1000);
  assert.equal(s.feed.length, feedLen);
  const { state, topup } = createTopup(s, 500, "manual-qr", t0);
  const r = confirmTopup(state, topup!.id, { amountBdt: 500, providerRef: "T" }, t0 + 1000);
  assert.equal(r.state.lowBalanceAlerted, false);
});

test("usage CSV signed deltas + escaping, invoice honest", () => {
  const { state, topup } = createTopup(seedEngine(t0), 500, "manual-qr", t0);
  assert.match(invoiceFor(topup!).note, /Not paid yet/);
  const r = confirmTopup(state, topup!.id, { amountBdt: 500, providerRef: 'A"B' }, t0 + 1000);
  const csv = usageCsv(r.state.ledger);
  assert.match(csv, /^date,type,credits_delta,balance_after,note\n/);
  assert.match(csv, /"topup","500","550"/);
  assert.match(csv, /A""B/);
  const inv = invoiceFor(r.state.topups![0]);
  assert.equal(inv.status, "paid");
  assert.equal(inv.amountBdt, 500);
});

test("bkash/manual not_configured without env, fetch never called", async () => {
  let calls = 0;
  const fetchFn = async () => { calls++; throw new Error("must not fetch"); };
  const cfg = getPaymentConfig({});
  const { topup } = createTopup(seedEngine(t0), 500, "bkash", t0);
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
  const { topup } = createTopup(seedEngine(t0), 500, "bkash", t0);
  const okFetch = async (url: string) => ({
    ok: true, status: 200,
    json: async () => url.includes("/token/grant") ? { id_token: "tok" }
      : url.includes("/create") ? { paymentID: "pay1", bkashURL: "https://bkash.example/pay" }
      : { transactionStatus: "Completed", amount: "500", trxID: "TRXBK", merchantInvoiceNumber: topup!.id },
  });
  const a = new BkashAdapter(cfg, okFetch as never);
  const created = await a.createPayment(topup!);
  assert.equal(created.ok, true);
  assert.equal(created.paymentId, "pay1");
  const v = await a.verifyPayment(topup!, { paymentId: "pay1" });
  assert.equal(v.ok, true);
  assert.equal(v.amountBdt, 500);
  assert.equal(v.providerRef, "TRXBK");

  const wrongFetch = async (url: string) => ({
    ok: true, status: 200,
    json: async () => url.includes("/token/grant") ? { id_token: "tok" }
      : { transactionStatus: "Completed", amount: "200", trxID: "X", merchantInvoiceNumber: topup!.id },
  });
  const bad = await new BkashAdapter(cfg, wrongFetch as never).verifyPayment(topup!, { paymentId: "pay1" });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "amount_mismatch");
});
