import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REASON_CHIPS, TEACH_DAILY_LIMIT, addRegressionCase, buildDraftInstruction,
  buildRegressionSuite, currentInstruction, diffLines, evaluatePublishGate,
  formatDiff, groundedMockReply, publishInstruction, recordFeedback,
  replayFeedback, runRegressionSuite, emptyTeachState, setCorrection,
  teachDayKey, teachExamples, teachRemainingToday, type TeachState,
} from "../src/lib/teach";

// 2026-12-28 16:00 Asia/Dhaka (UTC+6).
const T0 = Date.UTC(2026, 11, 28, 10, 0, 0);
const DAY = 86_400_000;

const down = (s: TeachState, n = 1, now = T0) => recordFeedback(s, {
  messageId: `m${n}`, conversationId: "c1",
  customerText: "earbuds dam koto?", botReply: "Earbuds ৳9,999, stock ache.",
  thumb: "down", reasons: ["wrong-price"],
}, now);

test("reason chips: down requires a valid chip, up stores none, dupes deduped", () => {
  const s0 = emptyTeachState("ws1");
  assert.ok(REASON_CHIPS.length >= 5 && REASON_CHIPS.every((c) => c.id && c.label));
  const noChip = recordFeedback(s0, { messageId: "m1", customerText: "dam?", botReply: "x", thumb: "down" }, T0);
  assert.match(noChip.error!, /reason chip/);
  assert.equal(noChip.state, s0); // unchanged reference on error
  const bad = recordFeedback(s0, { messageId: "m1", customerText: "dam?", botReply: "x", thumb: "down", reasons: ["nope"] }, T0);
  assert.match(bad.error!, /Unknown reason chip/);
  const ok = down(s0);
  assert.equal(ok.feedback?.status, "needs-correction");
  assert.deepEqual(ok.feedback?.reasons, ["wrong-price"]);
  const up = recordFeedback(ok.state, {
    messageId: "m2", customerText: "delivery time?", botReply: "Dhaka 1-2 din.",
    thumb: "up", reasons: ["wrong-price", "wrong-price"],
  }, T0);
  assert.equal(up.feedback?.status, "approved");
  assert.deepEqual(up.feedback?.reasons, []);
  assert.equal(s0.feedback.length, 0); // immutable
});

test("re-thumbing same message updates in place, flipping to down clears correction", () => {
  let s = down(emptyTeachState("ws1")).state;
  s = setCorrection(s, "fb-1", "Earbuds ৳1,450, stock ache.", T0).state;
  assert.equal(s.feedback[0].status, "corrected");
  const up = recordFeedback(s, {
    messageId: "m1", customerText: "earbuds dam koto?", botReply: "Earbuds ৳9,999, stock ache.", thumb: "up",
  }, T0 + 1000);
  assert.equal(up.state.feedback.length, 1);
  assert.equal(up.feedback?.correction, undefined);
  const backDown = recordFeedback(up.state, {
    messageId: "m1", customerText: "earbuds dam koto?", botReply: "Earbuds ৳9,999, stock ache.",
    thumb: "down", reasons: ["wrong-price"],
  }, T0 + 2000);
  assert.equal(backDown.feedback?.status, "needs-correction"); // fresh correction required
  assert.equal(backDown.feedback?.createdAt, T0);
});

test("correction line diff: add/remove/same via LCS, identical rejected", () => {
  const d = diffLines("line one\nwrong price 9999\nline three", "line one\nprice 1450\nline three\norder korun");
  assert.deepEqual(d.lines.map((l) => l.type), ["same", "remove", "add", "same", "add"]);
  assert.deepEqual([d.added, d.removed, d.unchanged, d.changed], [2, 1, 2, true]);
  assert.match(formatDiff(d), /- wrong price 9999\n\+ price 1450/);
  assert.equal(diffLines("a\r\nb\n", "a\nb").changed, false);
  assert.deepEqual(diffLines("", "new").lines.map((l) => l.type), ["add"]);

  let s = down(emptyTeachState("ws1")).state;
  assert.match(setCorrection(s, "fb-1", "Earbuds ৳9,999, stock ache.", T0).error!, /identical/);
  assert.match(setCorrection(s, "fb-1", "  ", T0).error!, /empty/);
  assert.match(setCorrection(s, "missing", "x", T0).error!, /not found/);
  const fixed = setCorrection(s, "fb-1", "Earbuds ৳1,450, stock ache.", T0);
  assert.equal(fixed.diff?.changed, true);
  s = fixed.state;
  const upState = recordFeedback(s, { messageId: "m9", customerText: "hi", botReply: "hello", thumb: "up" }, T0).state;
  assert.match(setCorrection(upState, "fb-2", "hi there", T0).error!, /Only a thumbs-down/);
});

test("replay mock is deterministic and grounded: correction > fact verbatim > clarify, invents nothing", () => {
  let s = down(emptyTeachState("ws1")).state;
  s = setCorrection(s, "fb-1", "Earbuds ৳1,450, stock ache.", T0).state;
  const facts = [{ id: "delivery", keywords: ["delivery", "charge"], text: "Dhaka delivery ৳60." }];
  const examples = teachExamples(s);

  const a = groundedMockReply("earbuds dam koto?", examples, facts);
  const b = groundedMockReply("earbuds dam koto?", examples, facts);
  assert.deepEqual(a, b); // deterministic
  assert.deepEqual([a.source, a.text, a.grounded], ["correction", "Earbuds ৳1,450, stock ache.", true]);
  // Near-match (extra word) still replays the correction.
  assert.equal(groundedMockReply("vai earbuds dam koto?", examples, facts).source, "correction");
  // Fact quoted verbatim, never composed.
  const fact = groundedMockReply("delivery charge koto?", examples, facts);
  assert.deepEqual([fact.source, fact.text], ["fact", "Dhaka delivery ৳60."]);
  // Unknown: clarify with no invented price/stock numbers.
  const unknown = groundedMockReply("iPhone 17 price koto?", examples, facts);
  assert.equal(unknown.source, "clarify");
  assert.ok(!/৳\d/.test(unknown.text));
  // Replay helper compares against the correction.
  const replay = replayFeedback(s, "fb-1", facts);
  assert.equal(replay.pass, true);
  assert.equal(replayFeedback(down(emptyTeachState("ws1")).state, "fb-1").error !== undefined, true);
});

test("regression suite: derived cases pass, removed lines excluded, conflicts/custom cases fail", () => {
  let s = down(emptyTeachState("ws1")).state;
  s = setCorrection(s, "fb-1", "Earbuds ৳1,450, stock ache.", T0).state;
  s = recordFeedback(s, { messageId: "m2", customerText: "delivery time?", botReply: "Dhaka 1-2 din.", thumb: "up" }, T0).state;
  const suite = buildRegressionSuite(s);
  assert.equal(suite.length, 2);
  assert.deepEqual(suite[0].expectExcludes, ["Earbuds ৳9,999, stock ache."]);
  const run = runRegressionSuite(s, "Be helpful.");
  assert.deepEqual([run.total, run.passed, run.ok], [2, 2, true]);
  assert.equal(run.fingerprint, runRegressionSuite(s, "Be helpful.").fingerprint);
  assert.notEqual(run.fingerprint, runRegressionSuite(s, "Be rude.").fingerprint);

  // Conflicting correction for the same question: earliest wins replay, other case fails.
  let conflict = recordFeedback(s, {
    messageId: "m3", customerText: "earbuds dam koto?", botReply: "Earbuds ৳5,000.",
    thumb: "down", reasons: ["wrong-price"],
  }, T0 + 1000).state;
  conflict = setCorrection(conflict, "fb-3", "Earbuds ৳2,000 special.", T0 + 1000).state;
  const conflictRun = runRegressionSuite(conflict, "Be helpful.");
  assert.equal(conflictRun.ok, false);
  assert.equal(conflictRun.cases.find((c) => c.id === "teach:fb-3")?.pass, false);

  const withCustom = addRegressionCase(s, {
    customerText: "warranty ache?", expectIncludes: ["7-day"], expectExcludes: [],
  }).state;
  assert.equal(runRegressionSuite(withCustom, "x").ok, false); // no fact taught -> clarify fails case
  const grounded = runRegressionSuite(withCustom, "x", [{ id: "w", keywords: ["warranty"], text: "7-day replacement." }]);
  assert.equal(grounded.ok, true);
  assert.match(addRegressionCase(s, { customerText: "x", expectIncludes: [], expectExcludes: [] }).error!, /expectIncludes/);
});

test("publish gate blocks unresolved/failing/empty, then creates instruction version data", () => {
  let s = down(emptyTeachState("ws1")).state;
  const gate = evaluatePublishGate(s, "Be helpful.");
  assert.equal(gate.ok, false);
  assert.match(gate.blockers.join(" "), /still need a correction/);
  const blocked = publishInstruction(s, { baseInstruction: "Be helpful." }, T0);
  assert.match(blocked.error!, /Publish blocked/);
  assert.equal(blocked.state, s);
  assert.equal(s.versions.length, 0);

  s = setCorrection(s, "fb-1", "Earbuds ৳1,450, stock ache.", T0).state;
  assert.equal(evaluatePublishGate(s, "   ").ok, false); // empty draft
  assert.equal(evaluatePublishGate(emptyTeachState("ws1"), "Be helpful.").ok, false); // empty suite

  const draft = buildDraftInstruction(s, "Be helpful.");
  assert.match(draft, /Learned rules/);
  assert.match(draft, /Quote prices only from the catalog/);
  assert.match(draft, /Reply like: Earbuds ৳1,450/);
  assert.equal(draft, buildDraftInstruction(s, "Be helpful.")); // deterministic

  const pub = publishInstruction(s, { baseInstruction: "Be helpful.", voiceStyle: "friendly", publishedBy: "owner" }, T0 + 5000);
  assert.equal(pub.error, undefined);
  assert.deepEqual(
    [pub.version?.workspaceId, pub.version?.version, pub.version?.status, pub.version?.voiceStyle, pub.version?.disclosure],
    ["ws1", 1, "published", "friendly", "This is an AI assistant."]);
  assert.equal(pub.version?.instruction, draft);
  assert.deepEqual(pub.version?.sourceFeedbackIds, ["fb-1"]);
  assert.deepEqual([pub.version?.regression.total, pub.version?.regression.passed], [1, 1]);
  assert.ok(pub.version?.regression.fingerprint);
  assert.equal(pub.state.feedback[0].status, "published");
  assert.equal(pub.state.feedback[0].publishedInVersion, 1);
  assert.equal(currentInstruction(pub.state)?.version, 1);

  // Second publish supersedes v1 and bumps version.
  const pub2 = publishInstruction(pub.state, { draftInstruction: "Be helpful. v2" }, T0 + 6000);
  assert.equal(pub2.version?.version, 2);
  assert.deepEqual(pub2.state.versions.map((v) => v.status), ["superseded", "published"]);
  assert.equal(currentInstruction(pub2.state)?.instruction, "Be helpful. v2");
});

test("30/day limit per workspace per Dhaka day; updates free, next day resets", () => {
  assert.equal(teachDayKey(T0), "2026-12-28");
  let s = emptyTeachState("ws1");
  for (let i = 1; i <= TEACH_DAILY_LIMIT; i++) {
    const r = recordFeedback(s, {
      messageId: `m${i}`, customerText: `question ${i}?`, botReply: `answer ${i}`, thumb: "up",
    }, T0 + i);
    assert.equal(r.error, undefined, `entry ${i}`);
    s = r.state;
  }
  assert.equal(teachRemainingToday(s, T0), 0);
  const over = recordFeedback(s, { messageId: "m31", customerText: "q?", botReply: "a", thumb: "up" }, T0 + 100);
  assert.match(over.error!, /30\/day/);
  assert.equal(over.state, s);
  // Re-thumbing an existing message at the limit still works (no new slot).
  const update = recordFeedback(s, {
    messageId: "m1", customerText: "question 1?", botReply: "answer 1",
    thumb: "down", reasons: ["too-long"],
  }, T0 + 200);
  assert.equal(update.error, undefined);
  assert.equal(update.state.feedback.length, TEACH_DAILY_LIMIT);
  // Next Dhaka day: slots reset.
  assert.equal(teachRemainingToday(s, T0 + DAY), TEACH_DAILY_LIMIT);
  const nextDay = recordFeedback(s, { messageId: "m31", customerText: "q?", botReply: "a", thumb: "up" }, T0 + DAY);
  assert.equal(nextDay.error, undefined);
  // Late-night UTC is already next day in Dhaka (UTC+6): 19:00Z = 01:00 next day.
  assert.equal(teachDayKey(Date.UTC(2026, 11, 28, 19, 0, 0)), "2026-12-29");
});
