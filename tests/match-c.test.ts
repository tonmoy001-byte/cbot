import test from "node:test"; import assert from "node:assert/strict";
import * as C from "../src/lib/complete";
import * as G from "../src/lib/gaps";
import { Dedupe, handleMetaEvent, type ChannelAdapter, type MetaEvent } from "../src/lib/meta";
import { fixtureEngine } from "../src/lib/conversation";
import { callConfig, createApiKey, fixturePlatformStore, handleApi, inventorySummary, recordCallOutcome, startCall } from "../src/lib/platform";
import { navGroups } from "../src/lib/seed";
const now = new Date("2026-12-28T10:00:00").getTime();
const adapter = (log: string[]): ChannelAdapter => ({
  sendText: async () => { log.push("text"); return { ok: true }; },
  sendCards: async () => ({ ok: true }), sendQuickReplies: async () => ({ ok: true }),
  sendMedia: async () => ({ ok: true }), sendOutbound: async () => { log.push("out"); return { ok: true }; },
  replyToComment: async () => { log.push("public"); return { ok: true }; },
  hideComment: async () => { log.push("hide"); return { ok: true }; },
  privateReply: async () => { log.push("private"); return { ok: true }; },
  deleteComment: async () => { log.push("delete"); return { ok: true }; },
  blockCommenter: async () => { log.push("block"); return { ok: true }; },
});
const msg = (over: Partial<MetaEvent> = {}): MetaEvent => ({ kind: "message", pageId: "page1", senderId: "psid1", timestamp: now, providerMessageId: `m${Math.random()}`, text: "earbuds dam koto", attachments: [], ...over });

test("channel store per-page + toggles", () => {
  let store = C.createChannelStore([C.defaultChannel("page1")]);
  store = C.toggleChannelSetting(store, "page1", "messenger", false).store;
  assert.equal(C.getChannelSettings(store, "page1").messenger, false);
  assert.equal(C.getChannelSettings(store, "page2").messenger, true); // no leak
  assert.equal(C.setChannelSettings(store, { ...C.defaultChannel("p"), waitSeconds: 999 }).ok, false);
});
test("sales reporting switch + future reject + caller helper", () => {
  const ch = C.defaultChannel("page1");
  assert.equal(C.reportSale({ ...ch, salesReporting: false }, { amountBdt: 100, messengerId: "m", orderedAt: now }, now, {}).status, "rejected");
  assert.equal(C.salesReport({ amountBdt: 100, messengerId: "m", orderedAt: now + 86400_000 }, now, {}).status, "rejected");
  const ok = C.reportSale(ch, { amountBdt: 100, messengerId: "m", orderedAt: now }, now, {});
  assert.equal(ok.status, "not_configured"); // gated, never fake-sent
});
test("handleMetaEvent enforces messenger/comments/memory/leads + wrong page", async () => {
  const log: string[] = []; const leads: unknown[] = [];
  const off = { ...C.defaultChannel("page1"), messenger: false };
  let r = await handleMetaEvent(msg(), { engine: fixtureEngine(now), adapter: adapter(log), dedupe: new Dedupe(), channel: off, flushNow: true, now });
  assert.equal(r.action, "ignored_messenger_off"); assert.equal(log.length, 0);
  r = await handleMetaEvent(msg({ pageId: "other" }), { engine: fixtureEngine(now), adapter: adapter(log), dedupe: new Dedupe(), expectedPageId: "page1", flushNow: true, now });
  assert.equal(r.action, "rejected_wrong_page");
  const comment = msg({ kind: "comment", commentId: "c1", postId: "post1", commentText: "price please", text: undefined });
  r = await handleMetaEvent(comment, { engine: fixtureEngine(now), adapter: adapter(log), dedupe: new Dedupe(), channel: { ...C.defaultChannel("page1"), comments: false }, now });
  assert.equal(r.action, "comment_off_channel");
  // base.keywordPrivate honoured + lead callback only when salesLeads on
  const rules = { keywordPrivate: ["offer"], hideWords: [], autoReplyText: "pub", privateText: "priv" };
  r = await handleMetaEvent({ ...comment, commentText: "offer ache?", providerMessageId: "cx1" },
    { engine: fixtureEngine(now), adapter: adapter(log), dedupe: new Dedupe(), commentRules: rules,
      channel: { ...C.defaultChannel("page1"), salesLeads: true }, onLead: (l) => leads.push(l), now });
  assert.equal(r.action, "comment_private-reply_lead"); assert.equal(leads.length, 1); assert.ok(r.lead);
  // memory off drops prior turns
  const eng = fixtureEngine(now);
  r = await handleMetaEvent(msg({ text: "hi" }), { engine: eng, adapter: adapter(log), dedupe: new Dedupe(), channel: { ...C.defaultChannel("page1"), memory: false }, flushNow: true, now });
  const conv = r.engine.conversations.find((c) => c.id === "meta-psid1")!;
  assert.ok(conv.messages.every((m) => m.at >= now));
});
test("comments post-rule store + fix-reply approval", () => {
  const store = G.setPostRule(G.createPostRuleStore(), { postId: "p1", enabled: false, note: "off" });
  assert.equal(G.commentAction("price", { keywordPrivate: ["price"], hideWords: [] }, G.getPostRule(store, "p1")).action, "off");
  assert.equal(G.commentAction("offer?", { keywordPrivate: ["offer"], hideWords: [] }).action, "private-reply");
  const sug = G.fixReplySuggestion("a", "b");
  assert.equal(G.approveFixReply(sug, "owner").publishable, true);
  assert.equal(G.rejectFixReply(sug, "owner").publishable, false);
  assert.equal(G.approveFixReply(sug, "").publishable, false);
});
test("call tasks, queues, outcome, canCall/on-duty in startCall, TELEPHONY env", async () => {
  const created = G.createCallTask({ customer: "Rahim", phone: "01700000001", reason: "callback", promisedAt: now + 1000 }, now);
  assert.ok(created.ok);
  assert.equal(G.createCallTask({ customer: "X", phone: "123", reason: "callback" }, now).ok, false);
  if (created.ok) {
    const done = G.completeCallTask([created.task], created.task.id, "callback", { now });
    assert.ok(done.ok); if (done.ok) assert.equal(done.tasks.filter((t) => !t.outcome).length, 1); // re-queued
  }
  const store = fixturePlatformStore(now);
  assert.equal(callConfig({ TELEPHONY_PROVIDER: "x", TELEPHONY_API_KEY: "k", TELEPHONY_FROM_NUMBER: "01" }).configured, true);
  const noFetch = async () => { throw new Error("must not fetch"); };
  assert.equal((await startCall(store, "01712345678", {}, noFetch, now, { role: "viewer", onDuty: true })).status, 403);
  assert.equal((await startCall(store, "01712345678", {}, noFetch, now, { role: "agent", onDuty: false })).status, 403);
  assert.equal((await startCall(store, "01712345678", {}, noFetch, now, { role: "agent", onDuty: true })).status, 503);
  store.callTasks = created.ok ? [created.task] : [];
  const rec = recordCallOutcome(store, store.callTasks[0].id, "answered", "confirmed", now);
  assert.ok(rec.ok); assert.match(store.calls[0].note, /answered/);
});
test("notifications helpers + badge count", () => {
  assert.equal(C.handoverNotification({ customerId: "c", name: "R", reason: "complaint" }).why, "human-requested");
  assert.equal(C.bookingNotification({ customerId: "c", name: "R", service: "demo" }).why, "booking");
  assert.equal(C.openNotificationCount([{ status: "open" }, { status: "done" }]), 1);
  assert.ok((navGroups as unknown as { items: string[][] }[]).flatMap((g) => g.items).some(([l, h]) => l === "Notifications" && h.includes("operations")));
});
test("analytics one labelled definition", () => {
  const a = C.analyticsDetail({ messages: 10, agentReplies: 2, teamReplies: 8, resolvedAlone: 7, chats: 10, firstReplySecs: [10, 20], hours: [0, 5] });
  assert.equal(a.resolutionPct, 70); assert.match(a.definition, /÷ all chats/); assert.equal(a.peakHour, 1);
  assert.equal(C.analyticsDetail({ messages: 0, agentReplies: 0, teamReplies: 0, resolvedAlone: 0, chats: 0, firstReplySecs: [], hours: [0, 0] }).peakHour, null);
});
test("team taxonomy incl billing, table derived, nav filter, invite once + accept", () => {
  assert.ok(C.TEAM_MODULES.includes("billing"));
  assert.equal(C.canModule("viewer", "billing"), false);
  assert.equal(C.canModule("owner", "billing", "act"), true);
  const table = C.teamPresetTable();
  assert.equal(table.find((r) => r.preset === "sales")!.cells[C.TEAM_MODULES.indexOf("billing")], "—");
  const viewerNav = C.navForPreset(navGroups, "viewer").flatMap((g) => g.items.map(([l]) => l));
  assert.ok(!viewerNav.includes("Billing")); assert.ok(viewerNav.includes("Inbox"));
  const reg = C.registerInvite([], "a@b.com", "sales", {});
  assert.ok(reg.token.length >= 32); assert.ok(!JSON.stringify(reg.store).includes(reg.token)); // hash only
  const acc = C.acceptInvite(reg.store, reg.token);
  assert.equal(acc.ok, true);
  assert.equal(C.acceptInvite(acc.store, reg.token).ok, false); // single use
  assert.equal(C.acceptInvite(reg.store, "wrong").ok, false);
});
test("activity structured entries", () => {
  const e = C.activityEntry({ actor: "agent-a", action: "inbox.claim", target: "t1", detail: "claimed", at: now });
  assert.match(C.formatActivity(e), /agent-a · inbox\.claim · t1/);
  assert.equal(C.appendActivity([], e).length, 1);
});
test("announcements banner/popup/list/read + feedback form", () => {
  const items: C.AnnouncementItem[] = [
    { id: "1", title: "B", body: "b", kind: "banner", active: true },
    { id: "2", title: "P", body: "p", kind: "popup", active: true },
    { id: "3", title: "L", body: "l", kind: "list", active: true }];
  let v = C.announcementViews(items, [], now);
  assert.equal(v.banner?.id, "1"); assert.equal(v.popup?.id, "2"); assert.equal(v.unreadCount, 3);
  v = C.announcementViews(items, C.markAnnouncementRead([], "1"), now);
  assert.equal(v.banner, null); assert.equal(v.list.length, 3);
  assert.equal(C.validateFeedback({ category: "bug", body: "x", voice: { sizeBytes: 10, mime: "audio/mpeg" }, screenshot: { sizeBytes: 10, mime: "image/png" } }, {}).ok, true);
  assert.equal(C.validateFeedback({ category: "nope", body: "" }, {}).ok, false);
  assert.equal(C.validateFeedback({ category: "bug", body: "x", screenshot: { sizeBytes: 10, mime: "text/plain" } }, {}).ok, false);
});
test("setup state machine + tick boxes", () => {
  let s = C.setupService();
  assert.equal(C.advanceSetup(s, "done").ok, false);
  s = C.advanceSetup(s, "offered").service as typeof s;
  s = C.advanceSetup(s, "paid").service as typeof s;
  assert.equal(s.status, "paid");
  let ticks = C.defaultSetupTicks();
  assert.equal(C.setupTicksDone(ticks), false);
  for (const t of ticks) ticks = C.toggleSetupTick(ticks, t.id);
  assert.equal(C.setupTicksDone(ticks), true);
});
test("inbox claim guard, labels, later, 1h silence auto-return + activity", () => {
  const t0: C.InboxThread = { id: "t1", status: "unread", mode: "ai", lastCustomerAt: now, labels: [] };
  const claimed = C.claimGuard(t0, "agent-a", now);
  assert.equal(claimed.ok, true);
  assert.equal(C.claimGuard(claimed.thread, "agent-b", now + 1000).ok, false); // cannot steal
  assert.equal(C.claimGuard(claimed.thread, "agent-a", now + 1000).ok, true);
  assert.equal(C.setLater(claimed.thread).status, "later");
  assert.deepEqual(C.addLabel(t0, "vip").labels, ["vip"]);
  const back = C.autoReturn(claimed.thread, now + 3600_000);
  assert.equal(back.returned, true); assert.equal(back.thread.mode, "ai");
  assert.equal(back.activity?.action, "inbox.auto_return");
  // customer activity resets silence
  assert.equal(C.autoReturn({ ...claimed.thread, lastCustomerAt: now + 3500_000 }, now + 3600_000).returned, false);
});
test("inventory stock value at cost, COGS, purchase/transfer API, stock-notify capture", () => {
  assert.deepEqual(C.stockValueAtCost([{ productId: "p1", qty: 2 }, { productId: "p2", qty: 3 }], { p1: 100 }),
    { valueBdt: 200, costedQty: 2, uncostedQty: 3 });
  assert.equal(C.cogsBdt([{ productId: "p1", qty: 2 }], { p1: 100 }).cogsBdt, 200);
  const cap = C.captureStockNotify([], { productId: "p1", phone: "01700000001" }, now);
  assert.equal(cap.ok, true);
  assert.equal(C.captureStockNotify(cap.list, { productId: "p1", phone: "01700000001" }, now).deduped, true);
  assert.equal(C.captureStockNotify([], { productId: "p1", phone: "123" }, now).ok, false);
  const store = fixturePlatformStore(now);
  const key = createApiKey(store, "test", ["read", "write"], now, {});
  assert.ok("plain" in key);
  const auth = { authorization: `Bearer ${"plain" in key ? key.plain : ""}` };
  const pur = handleApi(store, "POST", ["inventory", "purchases"], new URLSearchParams(), auth,
    { supplierId: "sup1", productId: "p1", qty: 10, unitCostBdt: 900, place: "Warehouse" }, now);
  assert.equal(pur.status, 201);
  const tr = handleApi(store, "POST", ["inventory", "transfer"], new URLSearchParams(), auth,
    { productId: "p1", from: "Warehouse", to: "Main shop", qty: 4 }, now);
  assert.equal(tr.status, 200);
  assert.equal(handleApi(store, "POST", ["inventory", "transfer"], new URLSearchParams(), auth,
    { productId: "p1", from: "Warehouse", to: "Main shop", qty: 999 }, now).status, 400);
  const sn = handleApi(store, "POST", ["inventory", "stock-notify"], new URLSearchParams(), auth,
    { productId: "p1", phone: "01700000001" }, now);
  assert.equal(sn.status, 201);
  const sum = inventorySummary(store);
  assert.ok(sum.stockValueBdt > 0); assert.ok(sum.stockUncostedQty > 0); // other products uncosted
  assert.ok("cogsBdt" in sum);
});
test("client-safe sha256 matches known vectors", () => {
  assert.equal(C.sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(C.sha256(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
});
