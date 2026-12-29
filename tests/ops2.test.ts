import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HOUR_MS, PRESET_PERMISSIONS, TEAM_PRESETS, actionQueue, activeAnnouncements, addCourierOrder,
  addTeamMember, applyCopilotWrite, archiveAnnouncement, assignCourier, assignNotification,
  broadcastGate, buildKnowledgeIndex, can, chunkText, computeAnalytics, confirmBooking,
  confirmCopilotWrite, copilotAnswer, createAnnouncement, createBroadcast, createLead,
  createNotification, dailyLeadQueue, declineBooking, dueBookingReminders, dueFollowups,
  editBroadcast, expireFollowups, exportCourierHandoff, feedbackSummary, guardNumbersAndLinks,
  leadsCsv, lossReasonSummary, markBroadcastSent, markFollowupSent, markHandedOff,
  markNotificationDone, markReminderSent, matchCandidates, matchWithAi, moveLead,
  permissionFor, proposeBooking, proposeCopilotWrite, publishAnnouncement, recordBroadcastTestSend,
  recordInterest, rejectCopilotWrite, removeKnowledge, reopenLead, rewriteWithAi, searchKnowledge,
  fixtureOps2, selectCourierOrders, stopInterest, submitFeedback, testKnowledge, triageFeedback,
  uploadKnowledge, verifyAdvance, courierLabels, type Ops2State,
} from "../src/lib/ops2";

const T0 = Date.UTC(2026, 11, 28, 4, 0, 0); // fixed clock
const empty = (): Ops2State => ({ ...fixtureOps2(T0), notifications: [], courierOrders: [],
  courierSelection: [], exportBatches: [], interests: [], broadcasts: [], leads: [],
  bookings: [], knowledge: [], announcements: [], feedback: [], copilotProposals: [] });

// --------------------------------------------------------- notifications
test("notifications: who/why/waiting, SLA breach sorts first, assign, mark-done", () => {
  const s0 = fixtureOps2(T0);
  const q = actionQueue(s0, T0);
  assert.equal(q.length, 2);
  assert.equal(q[0].why, "payment-verify"); // urgent, 20m waiting > 15m SLA
  assert.equal(q[0].sla, "breached");
  assert.equal(q[0].who.name, "Fatema (demo)");
  assert.ok(q[0].whyDetail.length > 0 && q[0].waitingMs === 20 * 60_000);
  assert.equal(q[1].assigneeId, s0.team[2].id);
  // assign + validation
  assert.equal(assignNotification(s0, q[0].id, "nobody", T0).error, "assignee_not_found");
  const assigned = assignNotification(s0, q[0].id, s0.team[1].id, T0);
  assert.equal(assigned.item?.assigneeId, s0.team[1].id);
  assert.equal(actionQueue(assigned.state, T0, { unassignedOnly: true }).length, 0);
  // dedupe open who+why+ref
  const dupe = createNotification(s0, { customerId: "cu2", name: "Fatema (demo)",
    why: "payment-verify", whyDetail: "again" }, T0);
  assert.equal(dupe.deduped, true);
  assert.equal(dupe.state.notifications.length, 2);
  // mark done: within/breached SLA reported, second time refused, immutability
  const done = markNotificationDone(assigned.state, q[0].id, s0.team[1].id, T0);
  assert.equal(done.withinSla, false);
  assert.equal(actionQueue(done.state, T0).length, 1);
  assert.equal(markNotificationDone(done.state, q[0].id, "x", T0).error, "already_done");
  assert.equal(s0.notifications[0].status, "open"); // original untouched
  const fresh = createNotification(empty(), { customerId: "c9", name: "A", why: "other",
    whyDetail: "check", priority: "low" }, T0);
  assert.equal(markNotificationDone(fresh.state, fresh.item!.id, "me", T0 + HOUR_MS).withinSla, true);
});

// --------------------------------------------------------------- courier
test("courier: bulk selection skips locked, labels, export-handoff lock, CSV", () => {
  let s = fixtureOps2(T0);
  const sel = selectCourierOrders(s, ["ORD-DEMO-1", "ORD-DEMO-2", "NOPE"]);
  assert.deepEqual(sel.selected, ["ORD-DEMO-1", "ORD-DEMO-2"]);
  assert.deepEqual(sel.skipped, [{ id: "NOPE", reason: "not_found" }]);
  s = sel.state;
  // labels blocked before courier assigned
  assert.equal(courierLabels(s).problems.length, 2);
  assert.equal(exportCourierHandoff(s, "me", T0).error, "label_incomplete");
  s = assignCourier(s, "steadfast").state;
  const { labels, problems } = courierLabels(s);
  assert.equal(problems.length, 0);
  assert.equal(labels[0].barcodeText, "ORD-DEMO-1"); // no invented tracking code
  assert.equal(labels[0].codBdt, 1510);
  const exp = exportCourierHandoff(s, "me", T0);
  assert.ok(exp.batch);
  assert.match(exp.batch!.csv, /order_id,recipient,phone/);
  assert.match(exp.batch!.csv, /ORD-DEMO-2,Karim \(demo\)/);
  s = exp.state;
  assert.equal(s.courierSelection.length, 0);
  // lock: exported orders cannot be re-selected or re-exported
  const again = selectCourierOrders(s, ["ORD-DEMO-1"]);
  assert.deepEqual(again.skipped, [{ id: "ORD-DEMO-1", reason: "locked_exported" }]);
  assert.equal(exportCourierHandoff(s, "me", T0).error, "empty_selection");
  // handoff once only
  const handed = markHandedOff(s, exp.batch!.id, T0 + HOUR_MS);
  assert.equal(handed.batch?.status, "handed-off");
  assert.equal(handed.state.courierOrders[0].status, "handed-off");
  assert.equal(markHandedOff(handed.state, exp.batch!.id, T0).error, "already_handed_off");
  // bad phone / missing address surface as label problems; CSV quoting
  let s2 = addCourierOrder(empty(), { id: "O,1", customer: 'A "B"', phone: "123",
    address: "", zone: "Dhaka", codBdt: 100, courier: "manual" }).state;
  s2 = selectCourierOrders(s2, ["O,1"]).state;
  assert.equal(courierLabels(s2).problems[0].reason, "status_pending_not_ready"); // export needs Approved/Ready-to-ship first
});

// ---------------------------------------------------- interest follow-ups
test("followups: hot max 2, warm max 1, product memory, 23h window, opt-out", () => {
  let s = empty();
  s = recordInterest(s, { customerId: "c1", name: "Rahim", productId: "p1",
    productName: "Wireless earbuds", level: "hot" }, T0).state;
  assert.equal(dueFollowups(s, T0 + HOUR_MS).length, 0); // not due (2h)
  const due1 = dueFollowups(s, T0 + 2 * HOUR_MS);
  assert.equal(due1.length, 1);
  assert.match(due1[0].text, /Wireless earbuds/); // product remembered
  assert.equal(due1[0].remaining, 2);
  s = markFollowupSent(s, "c1", T0 + 2 * HOUR_MS).state;
  assert.equal(markFollowupSent(s, "c1", T0 + 3 * HOUR_MS).error, "not_due");
  s = markFollowupSent(s, "c1", T0 + 20 * HOUR_MS).state; // 2nd, inside 23h
  assert.equal(s.interests[0].status, "completed");
  assert.equal(markFollowupSent(s, "c1", T0 + 21 * HOUR_MS).error, "cap_reached");
  // warm: exactly 1
  let w = recordInterest(empty(), { customerId: "c2", name: "Karim", productId: "p2",
    productName: "Smart watch", level: "warm" }, T0).state;
  w = markFollowupSent(w, "c2", T0 + 6 * HOUR_MS).state;
  assert.equal(w.interests[0].sent, 1);
  assert.equal(dueFollowups(w, T0 + 7 * HOUR_MS).length, 0);
  // 23h window: due time passed but window closed -> never send, sweep expires
  const old = recordInterest(empty(), { customerId: "c3", name: "Old", productId: "p1",
    productName: "Earbuds", level: "hot" }, T0).state;
  assert.equal(dueFollowups(old, T0 + 24 * HOUR_MS).length, 0);
  assert.equal(markFollowupSent(old, "c3", T0 + 24 * HOUR_MS).error, "window_expired");
  const swept = expireFollowups(old, T0 + 24 * HOUR_MS);
  assert.deepEqual(swept.expired, ["c3"]);
  assert.equal(swept.state.interests[0].status, "expired-window");
  // opt-out + stop + re-interest updates product without resetting sent count
  let o = recordInterest(empty(), { customerId: "c4", name: "N", productId: "p1",
    productName: "Earbuds", level: "hot", optedOut: true }, T0).state;
  assert.equal(markFollowupSent(o, "c4", T0 + 2 * HOUR_MS).error, "opted_out");
  o = stopInterest(o, "c4", "converted").state;
  assert.equal(o.interests[0].status, "stopped");
  const re = recordInterest(s, { customerId: "c1", name: "Rahim", productId: "p9",
    productName: "Speaker", level: "warm" }, T0 + 30 * HOUR_MS);
  assert.equal(re.interest?.productName, "Speaker");
});

// ------------------------------------------------------------- broadcast
test("broadcast: test-send gate, edit invalidates test, placeholder blocked", () => {
  let s = createBroadcast(empty(), { title: "Offer", segment: "buyers",
    message: "20% off today. STOP to opt out" }, T0).state;
  const id = s.broadcasts[0].id;
  assert.deepEqual(broadcastGate(s, id), { ok: false, reason: "test_send_required" });
  assert.equal(markBroadcastSent(s, id, 100, T0).error, "test_send_required");
  s = recordBroadcastTestSend(s, id, "01700000001", T0).state;
  assert.equal(broadcastGate(s, id).ok, true);
  // edit -> gate closes again
  s = editBroadcast(s, id, "25% off today. STOP to opt out").state;
  assert.equal(broadcastGate(s, id).reason, "test_send_required");
  s = recordBroadcastTestSend(s, id, "01700000001", T0).state;
  assert.equal(markBroadcastSent(s, id, 0, T0).error, "no_recipients");
  const sent = markBroadcastSent(s, id, 42, T0);
  assert.equal(sent.broadcast?.status, "sent");
  assert.equal(markBroadcastSent(sent.state, id, 42, T0).error, "already_sent");
  const ph = createBroadcast(empty(), { title: "X", segment: "all", message: "Hi {{name}}" }, T0).state;
  assert.equal(recordBroadcastTestSend(ph, ph.broadcasts[0].id, "017", T0).error, "unresolved_placeholder");
});

// ----------------------------------------------------------------- leads
test("leads: 6 stages, daily queue, loss reasons, CSV export", () => {
  let s = empty();
  const a = createLead(s, { name: "Rahim, Jr.", phone: "01700000001", interest: "Earbuds",
    nextActionAt: T0 - HOUR_MS }, T0 - 24 * HOUR_MS); s = a.state;
  const b = createLead(s, { name: "Nusrat", phone: "01700000004", interest: "Watch" }, T0); s = b.state;
  const c = createLead(s, { name: "Later", phone: "01700000005", interest: "Speaker",
    nextActionAt: T0 + 3 * 24 * HOUR_MS }, T0); s = c.state;
  assert.equal(createLead(s, { name: "Dupe", phone: "01700000001", interest: "X" }, T0).deduped, true);
  assert.equal(createLead(s, { name: "Bad", phone: "123", interest: "X" }, T0).error, "bad_phone");
  const queue = dailyLeadQueue(s, T0);
  assert.deepEqual(queue.map((l) => l.id), [a.lead!.id, b.lead!.id]); // overdue first; future excluded
  assert.equal(queue[0].overdue, true);
  assert.equal(queue[1].needsAction, true);
  // walk stages; lost needs a reason
  s = moveLead(s, a.lead!.id, "contacted", T0).state;
  s = moveLead(s, a.lead!.id, "qualified", T0).state;
  s = moveLead(s, a.lead!.id, "proposal", T0).state;
  assert.equal(moveLead(s, a.lead!.id, "lost", T0).error, "loss_reason_required");
  assert.equal(moveLead(s, a.lead!.id, "lost", T0, { lossReason: "other" }).error, "loss_reason_required");
  s = moveLead(s, a.lead!.id, "lost", T0, { lossReason: "price" }).state;
  assert.equal(moveLead(s, a.lead!.id, "new", T0).error, "terminal_stage");
  assert.equal(lossReasonSummary(s).price, 1);
  s = reopenLead(s, a.lead!.id, T0).state;
  assert.equal(s.leads.find((l) => l.id === a.lead!.id)?.stage, "contacted");
  s = moveLead(s, b.lead!.id, "won", T0).state;
  assert.equal(dailyLeadQueue(s, T0).some((l) => l.id === b.lead!.id), false);
  const csv = leadsCsv(s);
  assert.match(csv, /^id,name,phone,interest,stage/);
  assert.match(csv, /"Rahim, Jr\."/); // quoting
  assert.match(leadsCsv(s, "won"), /Nusrat/);
  assert.doesNotMatch(leadsCsv(s, "won"), /Rahim/);
});

// -------------------------------------------------------------- bookings
test("bookings: propose/decline, advance verify gate, reminder due, overlap", () => {
  let s = empty();
  const p = proposeBooking(s, { customer: "Fatema", phone: "01700000002", service: "Demo call",
    startAt: T0 + 48 * HOUR_MS, durationMin: 30, advanceBdt: 200 }, T0); s = p.state;
  const id = p.booking!.id;
  assert.equal(confirmBooking(s, id, T0).error, "advance_unverified");
  assert.equal(verifyAdvance(s, id, 100, T0).error, "advance_short");
  s = verifyAdvance(s, id, 200, T0).state;
  const confirmed = confirmBooking(s, id, T0); s = confirmed.state;
  assert.equal(confirmed.booking?.reminderDueAt, T0 + 24 * HOUR_MS);
  assert.equal(dueBookingReminders(s, T0 + 23 * HOUR_MS).length, 0);
  assert.equal(dueBookingReminders(s, T0 + 24 * HOUR_MS).length, 1);
  s = markReminderSent(s, id, T0 + 24 * HOUR_MS).state;
  assert.equal(markReminderSent(s, id, T0 + 25 * HOUR_MS).error, "already_sent");
  // overlap with confirmed slot rejected; decline needs reason + proposed state
  assert.equal(proposeBooking(s, { customer: "X", phone: "01700000009", service: "Demo call",
    startAt: T0 + 48 * HOUR_MS + 10 * 60_000, durationMin: 30 }, T0).error, "slot_taken");
  const p2 = proposeBooking(s, { customer: "Karim", phone: "01700000003", service: "Demo call",
    startAt: T0 + 72 * HOUR_MS, advanceBdt: 0 }, T0); s = p2.state;
  assert.equal(declineBooking(s, p2.booking!.id, "").error, "reason_required");
  const declined = declineBooking(s, p2.booking!.id, "No slot that day");
  assert.equal(declined.booking?.status, "declined");
  assert.equal(declineBooking(s, id, "x").error, "not_proposed"); // confirmed -> cancel, not decline
  assert.equal(proposeBooking(s, { customer: "X", phone: "01700000009", service: "S",
    startAt: T0 - HOUR_MS }, T0).error, "start_in_past");
  // no-advance booking confirms directly, reminder immediate if <24h away
  const soon = proposeBooking(empty(), { customer: "A", phone: "01700000001", service: "Call",
    startAt: T0 + 2 * HOUR_MS }, T0);
  const sc = confirmBooking(soon.state, soon.booking!.id, T0);
  assert.equal(dueBookingReminders(sc.state, T0).length, 1);
});

// ------------------------------------------------------------- knowledge
test("knowledge: upload text chunked+indexed, search, test-search, remove", () => {
  const para = "Delivery inside Dhaka costs 60 taka and takes one to two days. ".repeat(6);
  const text = `${para}\n\nCash on delivery is available. Warranty is 7 days for manufacturing defects.`;
  assert.ok(chunkText(text, 300, 50).length >= 2);
  assert.ok(chunkText(text, 300, 50).every((c) => c.length <= 360));
  let s = uploadKnowledge(empty(), { title: "Delivery policy", text }, T0, { maxChars: 300 }).state;
  const doc = s.knowledge[0];
  assert.ok(doc.chunks.length >= 2);
  const idx = buildKnowledgeIndex(s.knowledge);
  assert.ok(idx.get("delivery")?.length);
  const hits = searchKnowledge(s, "Dhaka delivery cost");
  assert.equal(hits[0].docId, doc.id);
  assert.match(hits[0].snippet, /Dhaka/);
  assert.equal(testKnowledge(s, "warranty days", doc.id).pass, true);
  assert.equal(testKnowledge(s, "warranty days", "KB-nope").pass, false);
  assert.equal(searchKnowledge(s, "refundxyz").length, 0);
  assert.equal(uploadKnowledge(s, { title: "Empty", text: "  " }, T0).error, "empty_text");
  s = removeKnowledge(s, doc.id).state;
  assert.equal(searchKnowledge(s, "delivery").length, 0);
  // seeded doc answers the demo question
  assert.equal(testKnowledge(fixtureOps2(T0), "outside Dhaka delivery taka").pass, true);
});

// ------------------------------------------------------------- analytics
test("analytics: peak hour, resolved-alone, first-reply, agent vs team", () => {
  const at = (h: number, m = 0) => Date.UTC(2026, 11, 28, h, m);
  const recs = [
    { id: "1", startedAt: at(10), firstReplyAt: at(10, 1), firstReplyBy: "ai" as const,
      resolvedAt: at(10, 5), resolvedBy: "ai" as const },
    { id: "2", startedAt: at(10, 30), firstReplyAt: at(10, 33), firstReplyBy: "agent" as const,
      resolvedAt: at(11), resolvedBy: "agent" as const, agentId: "ag1" },
    { id: "3", startedAt: at(10, 45), firstReplyAt: at(10, 47), firstReplyBy: "agent" as const,
      agentId: "ag1" },
    { id: "4", startedAt: at(20), firstReplyAt: at(20, 2), firstReplyBy: "ai" as const,
      resolvedAt: at(20, 9), resolvedBy: "ai" as const },
  ];
  const a = computeAnalytics(recs);
  assert.equal(a.peakHour, 10);
  assert.equal(a.peakCount, 3);
  assert.equal(a.hourly.length, 24);
  assert.equal(a.resolvedAlone, 2);
  assert.equal(a.resolvedAloneRate, 66.7); // 2 of 3 resolved, AI alone
  assert.equal(a.firstReply.count, 4);
  assert.equal(a.firstReply.medianMs, 2 * 60_000);
  assert.equal(a.firstReply.byAi, 2);
  assert.equal(a.agentVsTeam.team.resolvedByAgents, 1);
  assert.deepEqual(a.agentVsTeam.agents.map((x) => [x.agentId, x.conversations, x.resolved]),
    [["ag1", 2, 1]]);
  // tz offset shifts peak (Dhaka = UTC+6); empty input has no NaN/null peak
  assert.equal(computeAnalytics(recs, { tzOffsetMinutes: 360 }).peakHour, 16);
  const none = computeAnalytics([]);
  assert.equal(none.peakHour, null);
  assert.equal(none.firstReply.avgMs, null);
  assert.equal(none.resolvedAloneRate, 0);
});

// ------------------------------------------------------------------ team
test("team: 5 presets, per-module view/act, member overrides win", () => {
  assert.deepEqual(TEAM_PRESETS, ["owner", "manager", "agent", "marketer", "viewer"]);
  const s = fixtureOps2(T0);
  const [owner, manager, agent, marketer, viewer] = s.team;
  assert.ok(Object.values(PRESET_PERMISSIONS.owner).every((p) => p === "act"));
  assert.equal(can(manager, "team", "act"), false);
  assert.equal(can(manager, "team", "view"), true);
  assert.equal(can(agent, "notifications", "act"), true);
  assert.equal(can(agent, "broadcasts", "act"), false); // view-only
  assert.equal(can(agent, "broadcasts", "view"), true);
  assert.equal(can(marketer, "broadcasts", "act"), true);
  assert.equal(can(marketer, "courier", "view"), false);
  assert.equal(can(viewer, "leads", "view"), true);
  assert.equal(can(viewer, "leads", "act"), false);
  const custom = addTeamMember(s, { name: "Temp", preset: "viewer",
    overrides: { leads: "act", analytics: "none" } }).member!;
  assert.equal(permissionFor(custom, "leads"), "act");
  assert.equal(can(custom, "analytics", "view"), false);
  assert.equal(addTeamMember(s, { name: "", preset: "agent" }).error, "invalid_input");
});

// ----------------------------------------------- announcements / feedback
test("announcements window/audience + feedback rating/summary/triage", () => {
  let s = fixtureOps2(T0);
  assert.equal(activeAnnouncements(s, T0, "customers").length, 1);
  assert.equal(activeAnnouncements(s, T0, "team").length, 0); // seeded one is customers-only
  const draft = createAnnouncement(s, { title: "Later", body: "Starts tomorrow", audience: "team",
    startsAt: T0 + 24 * HOUR_MS, endsAt: T0 + 48 * HOUR_MS, createdBy: s.team[0].id }, T0);
  s = publishAnnouncement(draft.state, draft.announcement!.id).state;
  assert.equal(activeAnnouncements(s, T0, "team").some((a) => a.title === "Later"), false);
  assert.equal(activeAnnouncements(s, T0 + 25 * HOUR_MS, "team").some((a) => a.title === "Later"), true);
  assert.equal(activeAnnouncements(s, T0 + 49 * HOUR_MS, "team").some((a) => a.title === "Later"), false);
  s = archiveAnnouncement(s, draft.announcement!.id).state;
  assert.equal(publishAnnouncement(s, draft.announcement!.id).error, "archived");
  assert.equal(createAnnouncement(s, { title: "X", body: "Y", startsAt: T0, endsAt: T0,
    createdBy: "me" }, T0).error, "invalid_window");

  assert.equal(submitFeedback(s, { from: "A", rating: 6, text: "x" }, T0).error, "invalid_rating");
  s = submitFeedback(s, { from: "Karim (demo)", rating: 2, text: "Delivery was late" }, T0).state;
  const sum = feedbackSummary(s);
  assert.equal(sum.total, 2);
  assert.equal(sum.avgRating, 3.5);
  assert.equal(sum.unreviewed, 2);
  s = triageFeedback(s, s.feedback[0].id, "actioned").state;
  assert.equal(feedbackSummary(s).unreviewed, 1);
});

// --------------------------------------------------------------- copilot
test("copilot: propose -> confirm -> apply only; read answers; expiry/reject", () => {
  const s0 = fixtureOps2(T0);
  const target = actionQueue(s0, T0)[0];
  const proposed = proposeCopilotWrite(s0,
    { kind: "assign-notification", notificationId: target.id, assigneeId: s0.team[2].id }, T0);
  assert.ok(proposed.proposal);
  assert.match(proposed.proposal!.summary, /Assign/);
  // proposing did not write
  assert.equal(proposed.state.notifications.find((n) => n.id === target.id)?.assigneeId, undefined);
  // apply before confirm refused
  assert.equal(applyCopilotWrite(proposed.state, proposed.proposal!.id, T0).error, "confirm_required");
  const confirmed = confirmCopilotWrite(proposed.state, proposed.proposal!.id, s0.team[0].id, T0);
  assert.equal(confirmed.state.notifications.find((n) => n.id === target.id)?.assigneeId, undefined);
  const applied = applyCopilotWrite(confirmed.state, proposed.proposal!.id, T0);
  assert.equal(applied.proposal?.status, "applied");
  assert.equal(applied.state.notifications.find((n) => n.id === target.id)?.assigneeId, s0.team[2].id);
  assert.equal(applyCopilotWrite(applied.state, proposed.proposal!.id, T0).error, "not_confirmed");
  // unknown target, reject, expiry
  assert.equal(proposeCopilotWrite(s0, { kind: "move-lead", leadId: "nope", stage: "won" }, T0)
    .error, "target_not_found");
  const p2 = proposeCopilotWrite(s0, { kind: "publish-announcement",
    announcementId: s0.announcements[0].id }, T0);
  const rejected = rejectCopilotWrite(p2.state, p2.proposal!.id);
  assert.equal(confirmCopilotWrite(rejected.state, p2.proposal!.id, "me", T0).error, "not_proposed");
  const p3 = proposeCopilotWrite(s0, { kind: "stop-followup", customerId: "cu1", reason: "replied" }, T0);
  const expired = confirmCopilotWrite(p3.state, p3.proposal!.id, "me", T0 + 16 * 60_000);
  assert.equal(expired.error, "proposal_expired");
  assert.equal(expired.state.copilotProposals[0].status, "expired");
  // domain failure at apply -> failed card, target untouched
  const lead = s0.leads[0];
  const p4 = proposeCopilotWrite(s0, { kind: "move-lead", leadId: lead.id, stage: "lost" }, T0);
  const c4 = confirmCopilotWrite(p4.state, p4.proposal!.id, "me", T0);
  const f4 = applyCopilotWrite(c4.state, p4.proposal!.id, T0);
  assert.equal(f4.error, "loss_reason_required");
  assert.equal(f4.proposal?.status, "failed");
  // read answers come from state, no writes
  const ans = copilotAnswer(s0, "how is the action queue?", T0);
  assert.equal(ans.facts.open, 2);
  assert.equal(ans.facts.breached, 1);
  assert.match(copilotAnswer(s0, "leads today?", T0).answer, /today's queue/);
  assert.match(copilotAnswer(s0, "weather?", T0).answer, /confirm-card/);
});

// -------------------------------------------------------------------- AI
test("AI rewrite/match: not_configured gate, provider untouched, number/link guard", async () => {
  const original = "Earbuds price ৳1,450, delivery 60 taka. Order: https://shop.example/order/p1 or call 01712345678";
  let calls = 0;
  const provider = async () => { calls++; return "x"; };
  const unconfigured = await rewriteWithAi({}, original, provider);
  assert.equal(unconfigured.error, "not_configured");
  assert.equal(unconfigured.text, original); // original kept, nothing faked
  assert.equal(calls, 0); // provider never called without config
  assert.equal((await rewriteWithAi({ apiKey: "k" }, original, provider)).error, "not_configured");
  assert.equal((await matchWithAi({}, "earbuds", [{ id: "p1", name: "Earbuds" }], provider)).error,
    "not_configured");
  assert.equal(calls, 0);

  const cfg = { apiKey: "k", model: "m" };
  const good = await rewriteWithAi(cfg, original, async () =>
    "Grab the earbuds for ৳1450! Delivery is 60 taka. Order here https://shop.example/order/p1 or call 01712345678");
  assert.equal(good.ok, true); // 1,450 == 1450 accepted
  const badPrice = await rewriteWithAi(cfg, original, async () =>
    "Earbuds only ৳999, delivery 60 taka. https://shop.example/order/p1 01712345678");
  assert.equal(badPrice.error, "guard_violation");
  assert.equal(badPrice.text, original);
  assert.deepEqual(badPrice.guard?.addedNumbers, ["999"]);
  const badLink = await rewriteWithAi(cfg, original, async () =>
    "Earbuds ৳1,450 delivery 60 taka https://evil.example/x call 01712345678");
  assert.equal(badLink.error, "guard_violation");
  assert.deepEqual(badLink.guard?.addedLinks, ["https://evil.example/x"]);
  assert.equal(guardNumbersAndLinks("pay 500", "pay 500 and 500").ok, false); // multiset
  assert.equal((await rewriteWithAi(cfg, original, async () => { throw new Error("down"); })).error,
    "provider_error");

  const candidates = [{ id: "p1", name: "Wireless earbuds", priceBdt: 1450 },
    { id: "p2", name: "Smart watch", priceBdt: 2960 }];
  assert.equal((await matchWithAi(cfg, "earbuds dam?", candidates, async () => "p1")).candidate?.id, "p1");
  assert.equal((await matchWithAi(cfg, "earbuds?", candidates, async () => "p99")).error, "guard_violation");
  assert.equal(matchCandidates("wireless earbuds price", candidates)[0].id, "p1"); // deterministic, no AI
});
