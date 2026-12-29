import test from "node:test";
import assert from "node:assert/strict";
import { fixtureEngine } from "../src/lib/conversation";
import {
  CREDIT_PACKS, GatedStubAdapter, MIN_TOPUP_BDT, QR_TTL_MS, activateWhatsapp,
  applyPaylinkActivation, confirmTopup, createTopup, debitCredits, getPaymentConfig,
  normalizeEngine, paymentAdapters, paymentHealth, qrRenderData, quoteWhatsappSubscription,
  repeatTopup, statementForRange, usageCsv, validatePack, whatsappReminder,
} from "../src/lib/billing";
import {
  banPhone, blockFakeOrder, compareOrders, confirmPaymentLink, createPaymentLink,
  isPhoneBanned, paylinkCopyMessage, payerView, scoreFakeOrder, unbanPhone,
} from "../src/lib/paylinks";
import {
  addCourierOrder, addLeadTimeline, bookingPrintData, bookingWarnings, bookingsCsv,
  broadcastGate, broadcastOfferAgentContext, bulkCourierOrchestration, createBroadcast,
  createLead, dueFollowups, exportCourierHandoff, exportLeads, interestTier, interestTrend,
  invoicePrintData, leadDailyBucketsDhaka, leadDetail, leadStats, markFollowupSent,
  markHandedOff, markInTransit, markNoShow, moveLead, pathaoAuthFlow, proposeBooking,
  recordBroadcastTestSend, recordInterest, rescheduleBooking, searchBookings, searchLeads,
  fixtureOps2, selectCourierOrders, setBroadcastsSwitch, setFollowupsSwitch, setLeadPageSwitch,
  setOrderStatus, snoozeLead, toggleLeadStar, verifyAdvance, confirmBooking,
  type Ops2State,
} from "../src/lib/ops2";
import {
  broadcastOfferContext, createBroadcast as growthBroadcast, enroll, fixtureGrowth,
  setGrowthSwitch, testBroadcast,
} from "../src/lib/growth";
import { canDebit } from "../src/lib/repo";

const T0 = Date.UTC(2026, 11, 28, 4, 0, 0);
const H = 3600_000, D = 24 * H;
const empty = (): Ops2State => ({ ...fixtureOps2(T0), courierOrders: [], courierSelection: [],
  exportBatches: [], interests: [], broadcasts: [], leads: [], bookings: [], leadPages: [] });
const owner = { userId: "o1", workspaceId: "w1", role: "OWNER" as const };
const admin = { userId: "a1", workspaceId: "w1", role: "ADMIN" as const };

test("billing: min1000 packs/custom, terms gate, gated stubs, QR60, topup again", async () => {
  assert.deepEqual([...CREDIT_PACKS], [1000, 2000, 5000, 10000]);
  assert.equal(MIN_TOPUP_BDT, 1000);
  assert.ok(validatePack(999)); assert.equal(validatePack(1500), null); // custom
  assert.match(createTopup(fixtureEngine(T0), 1000, "bkash", T0).error!, /Terms gate/);
  const r = createTopup(fixtureEngine(T0), 1500, "nagad", T0, { termsAccepted: true });
  assert.ok(r.topup); assert.equal(r.state.credits, 50);
  for (const m of ["nagad", "card", "bank"] as const) {
    const a = paymentAdapters(getPaymentConfig({ NAGAD_MERCHANT_ID: "x", NAGAD_API_KEY: "y" }))[m];
    assert.ok(a instanceof GatedStubAdapter);
    assert.equal((await a.createPayment(r.topup!)).error, "not_configured"); // even with keys
    assert.equal((await a.verifyPayment(r.topup!, {})).error, "not_configured");
  }
  assert.equal(paymentHealth(getPaymentConfig({})).qrTtlSeconds, 60);
  assert.equal(QR_TTL_MS, 60_000);
  const qr = qrRenderData("PAYLOAD", T0, T0 + 30_000);
  assert.equal(qr.secondsLeft, 30); assert.equal(qr.expired, false); assert.equal(qr.render, "payload-text");
  assert.equal(qrRenderData("PAYLOAD", T0, T0 + 61_000).expired, true);
  const again = repeatTopup(r.state, r.topup!.id, T0 + H, { termsAccepted: true });
  assert.equal(again.topup!.amountBdt, 1500); assert.equal(again.topup!.repeatOf, r.topup!.id);
  assert.match(repeatTopup(r.state, r.topup!.id, T0).error!, /Terms gate/);
});

test("billing: debit non-negative + low-balance email queue, ledger attribution + statement", () => {
  const s = { ...fixtureEngine(T0), credits: 25, lowBalanceThreshold: 20 };
  const d1 = debitCredits(s, 10, { source: "ai-reply", channel: "messenger", conversationId: "c1", customerId: "cu1" }, T0);
  assert.equal(d1.debited, true); assert.equal(d1.state.credits, 15); assert.equal(d1.lowBalance, true);
  const norm = normalizeEngine(d1.state);
  assert.equal(norm.emailQueue.length, 1); assert.equal(norm.emailQueue[0].kind, "low-balance");
  assert.match(norm.emailQueue[0].detail, /no email sent/);
  const d2 = debitCredits(d1.state, 100, {}, T0 + 1);
  assert.equal(d2.debited, false); assert.equal(d2.state.credits, 15); // never negative
  assert.equal(normalizeEngine(d2.state).emailQueue.length, 1); // queued once
  const line = d1.state.ledger[0] as unknown as Record<string, string>;
  assert.equal(line.source, "ai-reply"); assert.equal(line.conversationId, "c1");
  const st = statementForRange(d1.state.ledger, T0 - D, T0 + D);
  assert.equal(st.debited, 10); assert.equal(st.closingBalance, 15);
  assert.equal(statementForRange(d1.state.ledger, T0 + D, T0 + 2 * D).count, 0);
  assert.match(usageCsv(d1.state.ledger, { fromAt: T0 - D, toAt: T0 + D }), /ai-reply/);
  assert.equal(canDebit(15, 15), true); assert.equal(canDebit(15, 16), false); assert.equal(canDebit(15, 0), false);
});

test("paylink purpose credit/whatsapp, copy message, confirm activates + owner notify queued", () => {
  assert.equal(createPaymentLink([], admin, { title: "x", amountBdt: 500, purpose: "credit" }, T0).error, "invalid_input");
  assert.equal(createPaymentLink([], admin, { title: "x", amountBdt: 1500, purpose: "whatsapp", whatsappMonths: 2 }, T0).error, "invalid_input");
  const c = createPaymentLink([], admin, { title: "Credits", amountBdt: 2000, purpose: "credit", shopName: "Demo Shop" }, T0);
  assert.equal(c.link!.creditAmount, 2000);
  assert.match(paylinkCopyMessage(c.link!, c.path!, "https://shop.example"), /2000 credits top-up.*https:\/\/shop\.example\/pay\//);
  assert.equal(payerView(c.links, c.link!.id, c.token!, T0)!.purposeLabel, "2000 credits top-up");
  const paid = confirmPaymentLink(c.links, owner, c.link!.id, { kind: "owner-confirm", providerRef: "TXN1", amountBdt: 2000 }, T0);
  assert.equal(paid.paid, true); assert.equal(paid.activation!.purpose, "credit");
  assert.equal(paid.ownerNotification!.delivered, false);
  const act = applyPaylinkActivation(fixtureEngine(T0), paid.link!, T0);
  assert.equal(act.activated, true); assert.equal(act.state.credits, 2050);
  assert.equal(normalizeEngine(act.state).ownerNotifyQueue.length, 1);
  assert.equal(applyPaylinkActivation(act.state, paid.link!, T0).duplicate, true);
  assert.equal(applyPaylinkActivation(act.state, paid.link!, T0).state.credits, 2050);
  const w = createPaymentLink([], admin, { title: "WA", amountBdt: 3000, purpose: "whatsapp", whatsappMonths: 3 }, T0);
  const wp = confirmPaymentLink(w.links, owner, w.link!.id, { kind: "owner-confirm", providerRef: "TXN2", amountBdt: 3000 }, T0);
  const wa = applyPaylinkActivation(fixtureEngine(T0), wp.link!, T0);
  assert.equal(normalizeEngine(wa.state).whatsappSub!.months, 3);
});

test("whatsapp subscription prorate/renewal/reminder", () => {
  const a = activateWhatsapp(fixtureEngine(T0), 1, T0);
  assert.equal(a.sub!.expiresAt, T0 + 30 * D);
  const renew = quoteWhatsappSubscription(a.state, 2, T0 + 10 * D, "extend");
  assert.equal(renew.dueBdt, 2000); assert.equal(renew.newExpiresAt, T0 + 90 * D);
  const restart = quoteWhatsappSubscription(a.state, 1, T0 + 15 * D, "restart");
  assert.equal(restart.prorated, true); assert.equal(restart.remainingCreditBdt, 500); assert.equal(restart.dueBdt, 500);
  assert.equal(whatsappReminder(a.state, T0 + 10 * D).due, false);
  const rem = whatsappReminder(a.state, T0 + 28 * D);
  assert.equal(rem.due, true); assert.equal(rem.queued, true);
  assert.equal(whatsappReminder(rem.state, T0 + 28 * D).queued, false); // once per expiry
  assert.ok(quoteWhatsappSubscription(a.state, 13, T0).error);
});

test("orders statuses, bulk courier gated, in-transit, Pathao stub, invoice/label, phone-safe locked export", () => {
  let s = empty();
  s = addCourierOrder(s, { id: "O1", customer: "Fatema", phone: "01700000002", address: "House 1, Dhaka", zone: "Dhaka", codBdt: 1510, itemSummary: "Earbuds x1" }).state;
  assert.equal(setOrderStatus(s, "O1", "ready-to-ship", T0).error, "bad_transition"); // must approve first
  assert.equal(setOrderStatus(s, "O1", "on-hold", T0).error, "hold_reason_required");
  s = setOrderStatus(s, "O1", "on-hold", T0, { note: "customer asked" }).state;
  assert.deepEqual(selectCourierOrders(s, ["O1"]).skipped, [{ id: "O1", reason: "on_hold" }]);
  s = setOrderStatus(s, "O1", "approved", T0).state;
  s = setOrderStatus(s, "O1", "ready-to-ship", T0).state;
  const bulk = bulkCourierOrchestration(s, ["O1"], "pathao", {}, T0);
  assert.equal(bulk.gated, true); assert.equal(bulk.status, "not_configured");
  assert.match(pathaoAuthFlow({}).detail, /Missing env/);
  assert.equal(pathaoAuthFlow({ PATHAO_CLIENT_ID: "a", PATHAO_CLIENT_SECRET: "b", PATHAO_USERNAME: "u", PATHAO_PASSWORD: "p", PATHAO_STORE_ID: "1" }).status, "not_configured_stub");
  s = bulk.state;
  const inv = invoicePrintData(s.courierOrders[0]);
  assert.equal(inv.statusLabel, "Ready to ship"); assert.equal(inv.totalBdt, 1510); assert.equal(inv.trackingCode, null);
  const exp = exportCourierHandoff(s, "me", T0);
  assert.ok(exp.batch); assert.match(exp.batch!.csv, /="01700000002"/); // phone-safe leading zero
  s = exp.state;
  assert.equal(s.courierOrders[0].status, "exported");
  assert.deepEqual(selectCourierOrders(s, ["O1"]).skipped, [{ id: "O1", reason: "locked_exported" }]);
  assert.equal(setOrderStatus(s, "O1", "pending", T0).error, "bad_transition"); // lock enforced
  s = markHandedOff(s, exp.batch!.id, T0).state;
  const transit = markInTransit(s, exp.batch!.id, T0);
  assert.deepEqual(transit.moved, ["O1"]); assert.equal(transit.state.courierOrders[0].status, "in-transit");
});

test("followup interest tiers trigger, final offer, trend, switch", () => {
  assert.equal(interestTier(["asked-price", "asked-delivery"]).level, "hot");
  assert.equal(interestTier(["clicked-product"]).level, "cold");
  let s = empty();
  s = recordInterest(s, { customerId: "c1", name: "Rahim", productId: "p1", productName: "Earbuds",
    signals: ["asked-price", "asked-stock"], finalOffer: "free delivery today" }, T0).state;
  assert.equal(s.interests[0].level, "hot");
  const due1 = dueFollowups(s, T0 + 2 * H);
  assert.doesNotMatch(due1[0].text, /Final offer/);
  s = markFollowupSent(s, "c1", T0 + 2 * H).state;
  const due2 = dueFollowups(s, T0 + 20 * H);
  assert.match(due2[0].text, /Final offer: free delivery today/);
  const trend = interestTrend(s, T0 + 20 * H);
  assert.equal(trend.byLevel.hot, 1); assert.equal(trend.signals7d, 1);
  const off = setFollowupsSwitch(s, false);
  assert.equal(dueFollowups(off, T0 + 20 * H).length, 0);
  assert.equal(markFollowupSent(off, "c1", T0 + 20 * H).error, "followups_off");
  // growth switch mirrors
  const g = setGrowthSwitch(fixtureGrowth(T0), "followupsEnabled", false);
  assert.match(enroll(g, "cu1", "abandoned", T0).error!, /OFF/);
});

test("broadcast audience/cards/test gate/offer agent context/switch", () => {
  let s = empty();
  assert.equal(createBroadcast(s, { title: "X", segment: "buyers", message: "hi",
    cards: [{ title: "C", buttons: [] }] }, T0).error, "invalid_card");
  s = createBroadcast(s, { title: "Eid", segment: "buyers", message: "20% off. STOP to opt out",
    audience: { segment: "buyers", tags: ["buyer"], minOrders: 1 },
    cards: [{ title: "Earbuds", buttons: [{ label: "Order", payload: "ORDER" }] }],
    offer: "20% off earbuds", offerExpiresAt: T0 + 7 * D }, T0).state;
  const id = s.broadcasts[0].id;
  assert.equal(s.broadcasts[0].audience!.inWindowOnly, true);
  assert.equal(broadcastGate(s, id).reason, "test_send_required");
  assert.equal(broadcastOfferAgentContext(s, T0), null); // not until test-passed
  s = recordBroadcastTestSend(s, id, "owner", T0).state;
  assert.match(broadcastOfferAgentContext(s, T0)!, /20% off earbuds/);
  assert.equal(broadcastGate(setBroadcastsSwitch(s, false), id).reason, "broadcasts_off");
  // growth mirror: test gate + offer context
  const g = growthBroadcast(fixtureGrowth(T0), { title: "Eid", message: "hi", segment: "recent-23h",
    scheduledAt: T0, offer: "20% off" }, T0);
  assert.equal(broadcastOfferContext(g.state, T0), null);
  const gt = testBroadcast(g.state, g.broadcast!.id, "owner", T0).state;
  assert.match(broadcastOfferContext(gt, T0)!, /20% off/);
});

test("leads per-page switch default off, follow-up rename, stats/star/untouched/search/Dhaka buckets/timeline/snooze/results/member-channel/export permission/duplicate", () => {
  let s = empty();
  assert.equal(createLead(s, { name: "A", phone: "01700000001", interest: "Earbuds", pageId: "pg1" }, T0).error, "lead_page_off");
  s = setLeadPageSwitch(s, "pg1", true);
  const a = createLead(s, { name: "Rahim", phone: "01700000001", interest: "Earbuds", pageId: "pg1", memberId: "m1", channel: "messenger", valueBdt: 1500 }, T0);
  s = a.state;
  const dupe = createLead(s, { name: "Rahim2", phone: "01700000001", interest: "Watch" }, T0);
  assert.equal(dupe.deduped, true); assert.match(dupe.duplicateWarning!, /Duplicate warning/);
  s = moveLead(s, a.lead!.id, "follow-up", T0 + H).state; // renamed stage alias
  assert.equal(s.leads[0].stage, "contacted");
  s = toggleLeadStar(s, a.lead!.id);
  const b = createLead(s, { name: "Nusrat", phone: "01700000004", interest: "Watch" }, T0 - 2 * D); s = b.state;
  assert.equal(searchLeads(s, "rahim").length, 1);
  assert.equal(searchLeads(s, "", { starred: true }).length, 1);
  assert.equal(searchLeads(s, "", { stage: "follow-up" }).length, 1);
  const stats = leadStats(s, T0);
  assert.equal(stats.starred, 1); assert.equal(stats.untouched, 1);
  assert.equal(stats.byChannel.messenger, 1); assert.equal(stats.byMember.m1, 1);
  const buckets = leadDailyBucketsDhaka(s, 7, T0);
  assert.equal(buckets.length, 7); assert.ok(buckets.some((x) => x.created >= 1));
  s = addLeadTimeline(s, a.lead!.id, "Called, interested", "m1", T0 + 2 * H).state;
  assert.ok(leadDetail(s, a.lead!.id)!.timeline.length >= 3);
  assert.equal(leadDetail(s, a.lead!.id)!.stageLabel, "Follow-up");
  s = snoozeLead(s, b.lead!.id, T0 + D, T0).state;
  assert.equal(leadStats(s, T0).snoozed, 1);
  s = moveLead(s, a.lead!.id, "won", T0 + 3 * H).state;
  assert.equal(leadStats(s, T0).results.wonValueBdt, 1500);
  const viewer = fixtureOps2(T0).team.find((m) => m.preset === "viewer")!;
  const agent = fixtureOps2(T0).team.find((m) => m.preset === "agent")!;
  assert.equal(exportLeads(s, { member: viewer }).error, "forbidden");
  const exp = exportLeads(s, { member: agent, maskPhone: true });
  assert.match(exp.csv!, /01700\*\*\*001/); assert.doesNotMatch(exp.csv!, /01700000001/);
  assert.match(exportLeads(s, { member: agent }).csv!, /="01700000001"/);
});

test("bookings price/serial/note/code, propose/reschedule/no-show, past/>24h warning, advance txn, search/export/print", () => {
  let s = empty();
  assert.ok(bookingWarnings({ startAt: T0 - H }, T0).some((w) => /past/.test(w)));
  assert.ok(bookingWarnings({ startAt: T0 + 48 * H, priceBdt: 1000 }, T0).some((w) => />24h|more than 24h/.test(w)));
  const p = proposeBooking(s, { customer: "Fatema", phone: "01700000002", service: "Demo call",
    startAt: T0 + 48 * H, advanceBdt: 200, priceBdt: 1000, note: "VIP" }, T0);
  s = p.state;
  assert.equal(p.booking!.serial, 1); assert.match(p.booking!.code!, /^BK-\d{8}-001$/);
  assert.equal(p.booking!.priceBdt, 1000); assert.equal(p.booking!.note, "VIP");
  assert.ok(p.warnings!.some((w) => /24h/.test(w)));
  assert.equal(verifyAdvance(s, p.booking!.id, 200, T0, "").error, "txn_id_required");
  s = verifyAdvance(s, p.booking!.id, 200, T0, "TXN99").state;
  assert.equal(s.bookings[0].advanceTxnId, "TXN99");
  s = confirmBooking(s, p.booking!.id, T0).state;
  const rs = rescheduleBooking(s, p.booking!.id, T0 + 72 * H, T0);
  s = rs.state; assert.equal(rs.booking!.startAt, T0 + 72 * H);
  assert.equal(markNoShow(s, p.booking!.id, T0).error, "not_started");
  s = markNoShow(s, p.booking!.id, T0 + 73 * H).state;
  assert.equal(s.bookings[0].status, "no-show");
  assert.equal(searchBookings(s, "fatema").length, 1);
  assert.match(bookingsCsv(s), /TXN99/); assert.match(bookingsCsv(s), /="01700000002"/);
  const print = bookingPrintData(s.bookings[0]);
  assert.equal(print.priceBdt, 1000); assert.equal(print.advanceTxnId, "TXN99");
});

test("fake-order block cancel+ban+unblock, compare data, form timing signal", () => {
  const fast = scoreFakeOrder({ id: "o1", totalBdt: 1500, name: "Rahim", phone: "01712345678",
    address: "House 1 Road 2 Dhaka", formFillMs: 400 });
  assert.ok(fast.signals.some((x) => x.code === "form_too_fast"));
  const slow = scoreFakeOrder({ id: "o2", totalBdt: 1500, name: "Rahim", phone: "01712345678",
    address: "House 1 Road 2 Dhaka", formFillMs: 30000, phoneVerified: true, previousOrders: 2 });
  assert.ok(slow.score < fast.score);
  const bad = { id: "o3", totalBdt: 35000, qty: 12, name: "test", phone: "01812345678", address: "x", formFillMs: 100 };
  const scored = scoreFakeOrder(bad);
  assert.equal(scored.action, "block");
  const block = blockFakeOrder(scored, bad, admin, {}, T0);
  assert.equal(block.ok, true); assert.deepEqual(block.actions, ["cancel-order", "ban-phone"]);
  assert.equal(block.cancel!.orderId, "o3");
  let bans = banPhone([], bad.phone, block.ban!.reason, { orderId: "o3" }, T0).bans;
  assert.equal(isPhoneBanned(bans, "+8801812345678"), true);
  assert.equal(scoreFakeOrder({ ...bad, bannedPhone: true }).score, 100);
  assert.equal(unbanPhone(bans, bad.phone, { userId: "v", workspaceId: "w1", role: "VIEWER" }).error, "forbidden");
  bans = unbanPhone(bans, bad.phone, admin).bans;
  assert.equal(isPhoneBanned(bans, bad.phone), false);
  const cmp = compareOrders({ ...bad }, { id: "o4", totalBdt: 1500, name: "Rahim", phone: bad.phone, address: "House 1 Road 2 Dhaka" });
  assert.equal(cmp.samePhone, true); assert.ok(cmp.rows.some((r) => r.field === "totalBdt" && !r.same));
  assert.ok(cmp.scores.a.score > cmp.scores.b.score);
});
