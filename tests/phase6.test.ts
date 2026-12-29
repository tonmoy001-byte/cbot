import test from "node:test";
import assert from "node:assert/strict";
import {
  WINDOW_MS, addBooking, addLead, applyOptOut, computeAnalytics, courierHealth,
  createBroadcast, createConsignment, enroll, isOptOut, onCustomerReply,
  onOrderPlaced, runDueBroadcasts, runDueFollowups, fixtureGrowth, segmentRecipients,
  sendSms, testBroadcast, updateShipment,
} from "../src/lib/growth";

const t0 = 1_700_000_000_000;
const H = 3600_000;

test("follow-up sends due step inside window, demo-labelled, then completes", () => {
  const { state } = enroll(fixtureGrowth(t0), "cu1", "abandoned", t0);
  const early = runDueFollowups(state, t0 + 1 * H);
  assert.equal(early.sent, 0);
  const due = runDueFollowups(state, t0 + 2 * H);
  assert.equal(due.sent, 1);
  assert.equal(due.state.enrollments[0].sentLog[0].demo, true);
  assert.match(due.state.enrollments[0].sentLog[0].text, /STOP/);
  const done = runDueFollowups(due.state, t0 + 20 * H);
  assert.equal(done.sent, 1);
  assert.equal(done.state.enrollments[0].status, "completed");
});

test("window block: stale customer never gets cold follow-up", () => {
  const { state } = enroll(fixtureGrowth(t0), "cu3", "abandoned", t0); // last msg 30h ago
  const r = runDueFollowups(state, t0 + 2 * H);
  assert.equal(r.sent, 0);
  assert.equal(r.blocked, 1);
  assert.equal(r.state.enrollments[0].status, "blocked-window");
  assert.equal(r.state.enrollments[0].sentLog.length, 0);
});

test("opt-out stops everything and excludes from segments", () => {
  assert.equal(isOptOut("STOP"), true);
  assert.equal(isOptOut("বন্ধ"), true);
  assert.equal(isOptOut("stop please send price"), false);
  const { state } = enroll(fixtureGrowth(t0), "cu1", "unpaid", t0);
  const out = applyOptOut(state, "cu1");
  assert.equal(out.enrollments[0].status, "stopped");
  assert.equal(out.customers.find((c) => c.id === "cu1")!.optedOut, true);
  const seg = segmentRecipients(out, "recent-23h", t0);
  assert.equal(seg.recipients.some((c) => c.id === "cu1"), false);
  assert.equal(enroll(out, "cu1", "review", t0).error !== undefined, true);
});

test("sequence stops on reply and on order", () => {
  let s = enroll(fixtureGrowth(t0), "cu1", "abandoned", t0).state;
  s = enroll(s, "cu2", "unpaid", t0).state;
  const replied = onCustomerReply(s, "cu1", t0 + H);
  assert.equal(replied.enrollments.find((e) => e.customerId === "cu1")!.status, "stopped");
  assert.equal(replied.customers.find((c) => c.id === "cu1")!.lastCustomerAt, t0 + H);
  const ordered = onOrderPlaced(s, "cu2");
  assert.equal(ordered.enrollments.find((e) => e.customerId === "cu2")!.status, "stopped");
  // post-delivery sequence is not stopped by an order
  let s2 = enroll(fixtureGrowth(t0), "cu2", "post-delivery", t0).state;
  s2 = onOrderPlaced(s2, "cu2");
  assert.equal(s2.enrollments[0].status, "active");
});

test("broadcast segment: 23h window only, no cold outreach", () => {
  const s = fixtureGrowth(t0);
  const seg = segmentRecipients(s, "recent-23h", t0);
  assert.deepEqual(seg.recipients.map((c) => c.id).sort(), ["cu1", "cu2"]); // cu3 stale, cu4 opted out
  assert.equal(seg.excluded, 2);
  const buyers = segmentRecipients(s, "buyers", t0);
  assert.deepEqual(buyers.recipients.map((c) => c.id), ["cu2"]);
  const r = createBroadcast(s, { title: "Offer", message: "Hi", segment: "recent-23h", scheduledAt: t0 }, t0);
  assert.equal(r.broadcast!.recipientIds.length, 2);
  assert.equal(runDueBroadcasts(r.state, t0 + H).state.broadcasts[0].status, "blocked"); // test-send gate
  const tested = testBroadcast(r.state, r.broadcast!.id, "owner", t0).state;
  const sent = runDueBroadcasts(tested, t0 + H);
  assert.equal(sent.state.broadcasts[0].status, "sent-demo");
  // scheduled after window closes -> blocked at creation
  const late = createBroadcast(s, { title: "Late", message: "Hi", segment: "recent-23h", scheduledAt: t0 + WINDOW_MS + H }, t0);
  assert.equal(late.error !== undefined, true);
  assert.equal(late.state.broadcasts.length, 0);
});

test("broadcast re-checks window at send time", () => {
  const r = createBroadcast(fixtureGrowth(t0), { title: "Offer", message: "Hi", segment: "recent-23h", scheduledAt: t0 + 22 * H }, t0);
  assert.equal(r.broadcast!.recipientIds.length, 1); // only cu1 still in window at +22h
  const sent = runDueBroadcasts(testBroadcast(r.state, r.broadcast!.id, "owner", t0).state, t0 + 30 * H);
  assert.equal(sent.state.broadcasts[0].status, "blocked");
});

test("leads and bookings validation, human-confirmed booking", () => {
  const s = fixtureGrowth(t0);
  assert.equal(addLead(s, { name: "X", phone: "123", interest: "Earbuds" }, t0).error !== undefined, true);
  const ok = addLead(s, { name: "Test", phone: "01712345678", interest: "Earbuds" }, t0);
  assert.equal(ok.state.leads[0].status, "new");
  assert.equal(addBooking(s, { customer: "X", phone: "01712345678", service: "Demo", date: "", time: "" }, t0).error !== undefined, true);
  const bk = addBooking(s, { customer: "X", phone: "01712345678", service: "Demo", date: "2026-12-30", time: "11:00" }, t0);
  assert.equal(bk.state.bookings[0].status, "pending");
});

test("courier and SMS not_configured, fetch never called", async () => {
  assert.deepEqual(courierHealth({}), { steadfast: "not_connected", pathao: "not_connected", sms: "not_connected" });
  let called = false;
  const fetchFn = async () => { called = true; throw new Error("must not be called"); };
  const order = { orderId: "O1", name: "X", phone: "01712345678", address: "Dhaka", codBdt: 1000 };
  assert.equal((await createConsignment("steadfast", order, {}, fetchFn)).status, "not_configured");
  assert.equal((await createConsignment("pathao", order, {}, fetchFn)).status, "not_configured");
  assert.equal((await sendSms("01712345678", "hi", {}, fetchFn)).status, "not_configured");
  assert.equal(called, false);
  // configured steadfast with injected fetch
  const okFetch = async () => ({ ok: true, status: 200, json: async () => ({ consignment: { tracking_code: "SF123" } }) });
  const ok = await createConsignment("steadfast", order, { STEADFAST_API_KEY: "k", STEADFAST_SECRET_KEY: "s" }, okFetch);
  assert.equal(ok.ok, true);
  assert.equal(ok.trackingCode, "SF123");
  const noTrack = await createConsignment("steadfast", order, { STEADFAST_API_KEY: "k", STEADFAST_SECRET_KEY: "s" },
    async () => ({ ok: true, status: 200, json: async () => ({}) }));
  assert.equal(noTrack.ok, false);
});

test("delivered shipment enrolls post-delivery + review", () => {
  const s = fixtureGrowth(t0);
  const next = updateShipment(s, "SH-1", "delivered", t0);
  assert.equal(next.shipments[0].status, "delivered");
  assert.deepEqual(next.enrollments.map((e) => e.kind).sort(), ["post-delivery", "review"]);
});

test("analytics maths, cancelled excluded", () => {
  const a = computeAnalytics({
    conversations: 40, customerMessages: 100, aiReplies: 50, savedReplies: 10, handovers: 4,
    orders: [{ total: 1000, status: "delivered" }, { total: 2000, status: "shipped" }, { total: 500, status: "cancelled" }],
    creditsSpent: 60, creditsBalance: 50, leads: 5, bookings: 2,
  });
  assert.equal(a.revenueBdt, 3000);
  assert.equal(a.avgOrderBdt, 1000);
  assert.equal(a.conversionPct, 7.5);
  assert.equal(a.handoverRatePct, 10);
  assert.equal(a.costPerOrderCredits, 20);
  const empty = computeAnalytics({ conversations: 0, customerMessages: 0, aiReplies: 0, savedReplies: 0, handovers: 0, orders: [], creditsSpent: 0, creditsBalance: 0, leads: 0, bookings: 0 });
  assert.equal(empty.conversionPct, 0);
  assert.equal(empty.avgOrderBdt, 0);
});
