import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  approveAllSafe, cancelPaymentLink, confirmPaymentLink, createBanglaQrIntent,
  createPaymentLink, dhakaDayKey, expirePaymentLinks, formatBdt, hashPayToken,
  isBanglaQrIntentLive, payerView, receiptData, resolveOrderReview,
  scoreFakeOrder, validateBanglaQrPayload, verifyCallbackHmac, verifyPayToken,
  type Actor, type PaymentLink, type PaymentProof,
} from "../src/lib/paylinks";

const T0 = Date.UTC(2026, 11, 28, 4, 0, 0); // 10:00 Asia/Dhaka
const owner: Actor = { userId: "u-owner", workspaceId: "ws1", role: "OWNER" };
const admin: Actor = { userId: "u-admin", workspaceId: "ws1", role: "ADMIN" };
const agent: Actor = { userId: "u-agent", workspaceId: "ws1", role: "AGENT" };
const viewer: Actor = { userId: "u-viewer", workspaceId: "ws1", role: "VIEWER" };
const otherOwner: Actor = { userId: "u-other", workspaceId: "ws2", role: "OWNER" };

function make(links: PaymentLink[] = [], over: Record<string, unknown> = {}, now = T0) {
  return createPaymentLink(links, admin,
    { title: "Earbuds order", amountBdt: 1500, shopName: "Demo Shop", orderId: "ORD-1",
      payerName: "Demo Customer", payerPhone: "+8801712345678", ...over }, now,
    { token: `tok-${links.length}-${now}`, id: `PL-TEST-${links.length}-${now}` });
}

test("admin/owner create only; token returned once, hash only stored; integer BDT", () => {
  const r = make();
  assert.equal(r.error, undefined);
  assert.equal(r.link?.status, "pending");
  assert.equal(r.link?.workspaceId, "ws1");
  assert.equal(r.link?.payerPhone, "01712345678");
  assert.equal(r.link?.tokenHash, hashPayToken(r.token!));
  assert.ok(!JSON.stringify(r.link).includes(r.token!));
  assert.ok(r.path?.startsWith(`/pay/${r.link!.id}?token=`));
  assert.equal(r.remainingToday, 4);
  assert.ok(verifyPayToken(r.link!, r.token!));
  assert.equal(verifyPayToken(r.link!, "wrong"), false);

  for (const actor of [agent, viewer])
    assert.equal(createPaymentLink([], actor, { title: "x", amountBdt: 100 }, T0).error, "forbidden");
  for (const amountBdt of [1500.5, 0, -100, 500_001, Number.NaN])
    assert.equal(make([], { amountBdt }).error, "invalid_input", String(amountBdt));
  assert.equal(make([], { payerPhone: "12345" }).error, "invalid_input");
  assert.equal(make([], { ttlMs: 60_000 }).error, "invalid_input"); // under 5 min
  assert.equal(formatBdt(150000), "৳1,50,000");
});

test("max 5/day/workspace (Dhaka day); 6th blocked, other workspace + next day ok, cancelled counts", () => {
  let links: PaymentLink[] = [];
  for (let i = 0; i < 5; i++) { const r = make(links); assert.equal(r.error, undefined); links = r.links; }
  const sixth = make(links);
  assert.equal(sixth.error, "daily_limit");
  assert.equal(sixth.remainingToday, 0);
  assert.equal(sixth.links.length, 5);

  const other = createPaymentLink(links, otherOwner, { title: "x", amountBdt: 100 }, T0);
  assert.equal(other.error, undefined); // quota is per workspace

  const cancelled = cancelPaymentLink(links, admin, links[0].id, T0);
  assert.equal(cancelled.link?.status, "cancelled");
  assert.equal(make(cancelled.links).error, "daily_limit"); // no cancel-recreate bypass
  assert.equal(cancelPaymentLink(links, agent, links[0].id, T0).error, "forbidden");

  assert.equal(dhakaDayKey(Date.UTC(2026, 11, 28, 18, 30)), "2026-12-29"); // 00:30 Dhaka
  assert.equal(make(links, {}, T0 + 24 * 60 * 60_000).error, undefined); // next Dhaka day
});

test("no-login payer view: token gate, no hash/workspace leak, expiry payable=false", () => {
  const r = make([], { ttlMs: 60 * 60_000 });
  const view = payerView(r.links, r.link!.id, r.token!, T0);
  assert.equal(view?.amountBdt, 1500);
  assert.equal(view?.amountFormatted, "৳1,500");
  assert.equal(view?.payable, true);
  assert.ok(!("tokenHash" in view!) && !("workspaceId" in view!) && !("createdBy" in view!));
  assert.equal(payerView(r.links, r.link!.id, "wrong-token", T0), null);
  assert.equal(payerView(r.links, "PL-NOPE", r.token!, T0), null);

  const later = T0 + 61 * 60_000;
  const expiredView = payerView(r.links, r.link!.id, r.token!, later);
  assert.equal(expiredView?.status, "expired");
  assert.equal(expiredView?.payable, false);
  assert.equal(expirePaymentLinks(r.links, later)[0].status, "expired");
});

test("paid ONLY via verified callback or owner confirm — never fake", () => {
  const r = make();
  const id = r.link!.id;
  const payerClaim = { kind: "payer-report", providerRef: "TRX1", amountBdt: 1500 } as unknown as PaymentProof;
  assert.equal(confirmPaymentLink(r.links, null, id, payerClaim, T0).error, "unverified");
  const unverified = { kind: "verified-callback", provider: "bkash", providerRef: "TRX1",
    amountBdt: 1500, signatureVerified: false } as unknown as PaymentProof;
  assert.equal(confirmPaymentLink(r.links, null, id, unverified, T0).error, "unverified");
  // admin/agent/other-workspace owner cannot owner-confirm
  for (const actor of [admin, agent, otherOwner, null])
    assert.equal(confirmPaymentLink(r.links, actor, id,
      { kind: "owner-confirm", providerRef: "TRX1", amountBdt: 1500 }, T0).error, "forbidden");
  assert.equal(confirmPaymentLink(r.links, owner, id,
    { kind: "owner-confirm", providerRef: " ", amountBdt: 1500 }, T0).error, "invalid_input");
  assert.equal(confirmPaymentLink(r.links, owner, id,
    { kind: "owner-confirm", providerRef: "TRX1", amountBdt: 1400 }, T0).error, "amount_mismatch");
  assert.equal(r.links[0].status, "pending"); // nothing above marked paid

  const paid = confirmPaymentLink(r.links, owner, id,
    { kind: "owner-confirm", providerRef: "TRX1", amountBdt: 1500 }, T0 + 1000);
  assert.equal(paid.paid, true);
  assert.equal(paid.link?.paidVia, "owner-confirm");
  assert.equal(paid.link?.confirmedBy, "u-owner");
  const dup = confirmPaymentLink(paid.links, owner, id,
    { kind: "owner-confirm", providerRef: "TRX1", amountBdt: 1500 }, T0 + 2000);
  assert.equal(dup.duplicate, true);
  assert.equal(expirePaymentLinks(paid.links, T0 + 365 * 24 * 60 * 60_000)[0].status, "paid");

  // verified callback path + replayed reference on a second link rejected
  const r2 = make(paid.links);
  const cb = confirmPaymentLink(r2.links, null, r2.link!.id,
    { kind: "verified-callback", provider: "bkash", providerRef: "TRX2", amountBdt: 1500, signatureVerified: true }, T0);
  assert.equal(cb.paid, true);
  assert.equal(cb.link?.provider, "bkash");
  const r3 = make(cb.links);
  assert.equal(confirmPaymentLink(r3.links, owner, r3.link!.id,
    { kind: "owner-confirm", providerRef: "TRX2", amountBdt: 1500 }, T0).error, "duplicate_ref");

  // expired link cannot be confirmed paid
  const short = make([], { ttlMs: 5 * 60_000 });
  const late = confirmPaymentLink(short.links, owner, short.link!.id,
    { kind: "owner-confirm", providerRef: "TRX9", amountBdt: 1500 }, T0 + 6 * 60_000);
  assert.equal(late.error, "expired");
  assert.equal(late.links[0].status, "expired");
});

test("callback HMAC: correct signature only, fail closed without secret", () => {
  const body = JSON.stringify({ trxID: "TRX1", amount: 1500 });
  const sig = createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.equal(verifyCallbackHmac("s3cret", body, sig), true);
  assert.equal(verifyCallbackHmac("s3cret", body, `sha256=${sig}`), true);
  assert.equal(verifyCallbackHmac("s3cret", `${body} `, sig), false);
  assert.equal(verifyCallbackHmac("", body, sig), false);
  assert.equal(verifyCallbackHmac("s3cret", body, null), false);
});

test("A4 receipt data only when paid, phone masked", () => {
  const r = make();
  assert.equal(receiptData(r.link!), null); // pending is not a receipt
  const paid = confirmPaymentLink(r.links, null, r.link!.id,
    { kind: "verified-callback", provider: "bkash", providerRef: "TRX7", amountBdt: 1500, signatureVerified: true }, T0);
  const receipt = receiptData(paid.link!);
  assert.deepEqual(receipt?.page, { size: "A4", widthMm: 210, heightMm: 297, orientation: "portrait", marginMm: 15 });
  assert.equal(receipt?.status, "paid");
  assert.equal(receipt?.amountFormatted, "৳1,500");
  assert.equal(receipt?.providerRef, "TRX7");
  assert.equal(receipt?.payerPhoneMasked, "01712***678");
  assert.match(receipt!.note, /verified provider callback/);
});

test("Bangla QR: payload string + 60s intent, not_configured without payee, no image claim", () => {
  const r = make();
  const noPayee = createBanglaQrIntent(r.link!, null, T0);
  assert.equal(noPayee.ok, false);
  assert.equal(noPayee.error, "not_configured");
  assert.equal(noPayee.payload, undefined);

  const intent = createBanglaQrIntent(r.link!,
    { merchantName: "Demo Shop", merchantAccount: "01712345678", acquirerGui: "bd.example.acquirer" }, T0);
  assert.equal(intent.ok, true);
  assert.ok(intent.payload!.startsWith("000201010212")); // EMV dynamic
  assert.ok(intent.payload!.includes("5303050")); // BDT
  assert.ok(intent.payload!.includes("54071500.00")); // amount
  assert.ok(intent.payload!.includes("5802BD"));
  assert.ok(intent.payload!.includes("ORD-1")); // reference
  assert.equal(validateBanglaQrPayload(intent.payload!), true);
  assert.equal(validateBanglaQrPayload(`${intent.payload!.slice(0, -1)}0`), false); // CRC breaks
  assert.equal(intent.expiresAt, T0 + 60_000);
  assert.equal(intent.ttlSeconds, 60);
  assert.equal(isBanglaQrIntentLive(intent, T0 + 59_000), true);
  assert.equal(isBanglaQrIntentLive(intent, T0 + 60_000), false);
  assert.match(intent.note!, /no QR image is generated/);
  assert.equal(r.link!.status, "pending"); // intent/scan never marks paid

  // intent capped by link expiry; expired link + non-ASCII payee rejected
  const short = make([], { ttlMs: 5 * 60_000 });
  const capped = createBanglaQrIntent(short.link!,
    { merchantName: "Demo Shop", merchantAccount: "01712345678", acquirerGui: "bd.example.acquirer" },
    T0 + 4.5 * 60_000);
  assert.equal(capped.expiresAt, short.link!.expiresAt);
  assert.equal(createBanglaQrIntent(short.link!,
    { merchantName: "Demo Shop", merchantAccount: "01712345678", acquirerGui: "bd.example.acquirer" },
    T0 + 6 * 60_000).error, "not_pending");
  assert.equal(createBanglaQrIntent(r.link!,
    { merchantName: "ডেমো শপ", merchantAccount: "01712345678", acquirerGui: "bd.example.acquirer" }, T0).error,
    "invalid_input");
});

test("fake-order scoring: Safe approve, Doubtful call, high-risk block, approve-all-safe", () => {
  const safe = scoreFakeOrder({ id: "o1", totalBdt: 1500, name: "Demo Customer", phone: "01712345678",
    address: "House 12, Road 5, Dhanmondi, Dhaka", payment: "prepaid", prepaidVerified: true,
    phoneVerified: true, previousOrders: 4 });
  assert.equal(safe.verdict, "Safe");
  assert.equal(safe.action, "approve");
  assert.ok(safe.score < 30);

  const doubtful = scoreFakeOrder({ id: "o2", totalBdt: 12000, name: "Rahim", phone: "01812345678",
    address: "Dhaka", payment: "COD" });
  assert.equal(doubtful.verdict, "Doubtful");
  assert.equal(doubtful.action, "call");
  assert.ok(doubtful.reasons.includes("Cash on delivery"));
  assert.ok(doubtful.signals.length >= 3);

  const blocked = scoreFakeOrder({ id: "o3", totalBdt: 35000, qty: 12, name: "test", phone: "123",
    address: "asdf", payment: "COD", samePhoneOrders24h: 6, previousCancelsOrReturns: 3 });
  assert.equal(blocked.verdict, "Doubtful");
  assert.equal(blocked.action, "block");
  assert.equal(blocked.score, 100);

  const batch = approveAllSafe([
    { id: "o1", totalBdt: 1500, name: "Demo Customer", phone: "01712345678",
      address: "House 12, Road 5, Dhanmondi, Dhaka", payment: "prepaid", prepaidVerified: true, previousOrders: 4 },
    { id: "o2", totalBdt: 12000, name: "Rahim", phone: "01812345678", address: "Dhaka", payment: "COD" },
    { id: "o3", totalBdt: 35000, name: "test", phone: "123", address: "asdf", payment: "COD", samePhoneOrders24h: 6 },
  ]);
  assert.deepEqual(batch.approvedIds, ["o1"]); // Safe only, never Doubtful
  assert.deepEqual(batch.callIds, ["o2"]);
  assert.deepEqual(batch.blockedIds, ["o3"]);

  // overriding a Doubtful approve needs ADMIN+ and a note
  assert.equal(resolveOrderReview(doubtful, agent, "approve", "called").ok, false);
  assert.equal(resolveOrderReview(doubtful, admin, "approve").ok, false);
  assert.equal(resolveOrderReview(doubtful, admin, "approve", "Called, confirmed address").ok, true);
  assert.equal(resolveOrderReview(safe, agent, "approve").ok, true);
  assert.equal(resolveOrderReview(blocked, agent, "block").ok, true);
  assert.equal(resolveOrderReview(safe, viewer, "approve").ok, false);
});
