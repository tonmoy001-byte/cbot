// Teach thumbs loop — pure TS, no deps, no I/O, no randomness.
//
// Operator thumbs a bot reply up/down. Down requires a reason chip and a
// corrected reply (line-diffed against the original). Corrections + approved
// replies become replay examples for a deterministic, grounded mock (it only
// ever returns an operator-approved/corrected reply, a supplied fact verbatim,
// or a clarify — it invents no price/stock/fact). Publishing is gated on the
// regression suite built from those examples plus any custom cases, and
// creates instruction-version data ready to persist (AgentInstruction-shaped:
// workspaceId/version/status/voiceStyle/disclosure, plus body + provenance).
//
// All functions are pure/immutable: they return a new state, or the SAME state
// reference with an `error` when validation fails (callers can check `error`
// or reference equality). Time is always passed in (`now`, ms epoch) so tests
// and replay are deterministic. The 30/day teach limit is per workspace per
// Asia/Dhaka calendar day, counted from feedback creation timestamps.

export const TEACH_DAILY_LIMIT = 30;
export const TEACH_TIMEZONE = "Asia/Dhaka";

export const REASON_CHIPS = [
  { id: "wrong-price", label: "Wrong price", rule: "Quote prices only from the catalog/facts given; never guess a price." },
  { id: "wrong-stock", label: "Wrong stock", rule: "State stock only from the catalog/facts given; never invent availability." },
  { id: "wrong-product", label: "Wrong product", rule: "Confirm which product the customer means before answering about it." },
  { id: "invented-fact", label: "Made something up", rule: "If a fact is not in the catalog/knowledge given, say so and offer a human — do not invent it." },
  { id: "did-not-answer", label: "Didn't answer", rule: "Answer the customer's actual question first, then add details." },
  { id: "rude-tone", label: "Rude / wrong tone", rule: "Stay polite and friendly; apologise briefly when something is unavailable." },
  { id: "too-long", label: "Too long", rule: "Keep replies short: the key fact first, one next step." },
  { id: "wrong-language", label: "Wrong language", rule: "Reply in the customer's language (Bangla/Banglish/English as they used)." },
  { id: "other", label: "Other", rule: "" },
] as const;

export type ReasonChipId = (typeof REASON_CHIPS)[number]["id"];
const CHIP_IDS = new Set<string>(REASON_CHIPS.map((c) => c.id));
export const isReasonChip = (v: string): v is ReasonChipId => CHIP_IDS.has(v);

export type Thumb = "up" | "down";
export type FeedbackStatus = "approved" | "needs-correction" | "corrected" | "published";

export type TeachFeedback = {
  id: string;
  workspaceId: string;
  messageId: string;
  conversationId?: string;
  customerText: string;
  botReply: string;
  thumb: Thumb;
  reasons: ReasonChipId[];
  note?: string;
  /** Operator's corrected reply (thumbs-down only). */
  correction?: string;
  status: FeedbackStatus;
  createdAt: number;
  updatedAt: number;
  /** Instruction version this feedback was published in, if any. */
  publishedInVersion?: number;
};

/** A grounded fact the replay mock may quote verbatim. Nothing else is claimed. */
export type GroundFact = { id: string; keywords: string[]; text: string };

export type RegressionCase = {
  id: string;
  customerText: string;
  expectIncludes: string[];
  expectExcludes: string[];
  sourceFeedbackId?: string;
};

export type InstructionVersion = {
  id: string;
  workspaceId: string;
  version: number;
  status: "published" | "superseded";
  /** Full instruction body to persist/use. */
  instruction: string;
  voiceStyle?: string;
  disclosure: string;
  sourceFeedbackIds: string[];
  regression: { total: number; passed: number; fingerprint: string };
  publishedBy?: string;
  publishedAt: number;
};

export type TeachState = {
  workspaceId: string;
  feedback: TeachFeedback[];
  customCases: RegressionCase[];
  versions: InstructionVersion[];
};

export function seedTeachState(workspaceId = "demo"): TeachState {
  return { workspaceId, feedback: [], customCases: [], versions: [] };
}

// ---------------------------------------------------------------- day limit

const dayFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TEACH_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit",
});
/** Asia/Dhaka calendar day key, e.g. "2026-12-28". */
export const teachDayKey = (at: number): string => dayFmt.format(new Date(at));

export function teachUsedToday(s: TeachState, now: number): number {
  const day = teachDayKey(now);
  return s.feedback.filter((f) => teachDayKey(f.createdAt) === day).length;
}
export const teachRemainingToday = (s: TeachState, now: number): number =>
  Math.max(0, TEACH_DAILY_LIMIT - teachUsedToday(s, now));

// ------------------------------------------------------------------ feedback

export type FeedbackInput = {
  id?: string;
  messageId: string;
  conversationId?: string;
  customerText: string;
  botReply: string;
  thumb: Thumb;
  reasons?: string[];
  note?: string;
};

/**
 * Record a thumb. One entry per messageId: re-thumbing the same message
 * updates it in place and does NOT consume another daily slot. A new entry
 * consumes 1 of TEACH_DAILY_LIMIT for that Dhaka day. Thumbs-down requires at
 * least one valid reason chip; thumbs-up stores no reasons/correction.
 * Flipping a previously approved/published reply to down clears its old
 * correction so a fresh one is required before publish.
 */
export function recordFeedback(
  s: TeachState, input: FeedbackInput, now = Date.now(),
): { state: TeachState; error?: string; feedback?: TeachFeedback } {
  if (!input.messageId.trim()) return { state: s, error: "messageId needed." };
  if (!input.customerText.trim()) return { state: s, error: "customerText needed — nothing to teach from." };
  if (!input.botReply.trim()) return { state: s, error: "botReply needed — nothing to thumb." };
  const reasons = [...new Set(input.reasons ?? [])];
  const invalid = reasons.filter((r) => !isReasonChip(r));
  if (invalid.length) return { state: s, error: `Unknown reason chip(s): ${invalid.join(", ")}.` };
  if (input.thumb === "down" && reasons.length === 0)
    return { state: s, error: "Thumbs-down needs at least one reason chip." };

  const existing = s.feedback.find((f) => f.messageId === input.messageId);
  if (!existing && teachRemainingToday(s, now) <= 0)
    return { state: s, error: `Teach limit reached: ${TEACH_DAILY_LIMIT}/day for this workspace. Try again tomorrow.` };
  if (input.id && s.feedback.some((f) => f.id === input.id && f.messageId !== input.messageId))
    return { state: s, error: `Feedback id ${input.id} already exists.` };

  const base: TeachFeedback = existing ?? {
    id: input.id ?? `fb-${s.feedback.length + 1}`,
    workspaceId: s.workspaceId,
    messageId: input.messageId,
    createdAt: now,
    customerText: input.customerText,
    botReply: input.botReply,
    thumb: input.thumb,
    reasons: [],
    status: "approved",
    updatedAt: now,
  };
  const flippedToDown = existing !== undefined && existing.thumb === "up" && input.thumb === "down";
  const feedback: TeachFeedback = {
    ...base,
    conversationId: input.conversationId ?? base.conversationId,
    customerText: input.customerText,
    botReply: input.botReply,
    thumb: input.thumb,
    reasons: input.thumb === "down" ? (reasons as ReasonChipId[]) : [],
    note: input.note?.trim() ? input.note.trim() : undefined,
    correction: input.thumb === "up" || flippedToDown ? undefined : base.correction,
    publishedInVersion: input.thumb === "up" ? base.publishedInVersion : undefined,
    status: input.thumb === "up" ? "approved"
      : !flippedToDown && base.correction ? "corrected" : "needs-correction",
    updatedAt: now,
  };
  const next = existing
    ? { ...s, feedback: s.feedback.map((f) => (f.messageId === input.messageId ? feedback : f)) }
    : { ...s, feedback: [...s.feedback, feedback] };
  return { state: next, feedback };
}

// ---------------------------------------------------------------- line diff

export type DiffLine = {
  type: "same" | "add" | "remove";
  text: string;
  /** 1-based line number in the original (same/remove) or correction (same/add). */
  beforeLine?: number;
  afterLine?: number;
};
export type CorrectionDiff = {
  lines: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
  changed: boolean;
};

const toLines = (text: string): string[] => {
  const body = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  return body === "" ? [] : body.split("\n");
};

/** LCS line diff of a correction against the original reply. Deterministic. */
export function diffLines(before: string, after: string): CorrectionDiff {
  const a = toLines(before), b = toLines(after);
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const lines: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { lines.push({ type: "same", text: a[i], beforeLine: i + 1, afterLine: j + 1 }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { lines.push({ type: "remove", text: a[i], beforeLine: i + 1 }); i++; }
    else { lines.push({ type: "add", text: b[j], afterLine: j + 1 }); j++; }
  }
  while (i < a.length) { lines.push({ type: "remove", text: a[i], beforeLine: i + 1 }); i++; }
  while (j < b.length) { lines.push({ type: "add", text: b[j], afterLine: j + 1 }); j++; }
  const added = lines.filter((l) => l.type === "add").length;
  const removed = lines.filter((l) => l.type === "remove").length;
  return { lines, added, removed, unchanged: lines.length - added - removed, changed: added + removed > 0 };
}

export const formatDiff = (d: CorrectionDiff): string =>
  d.lines.map((l) => `${l.type === "add" ? "+" : l.type === "remove" ? "-" : " "} ${l.text}`).join("\n");

/** Attach/replace the corrected reply for a thumbs-down entry. */
export function setCorrection(
  s: TeachState, feedbackId: string, correction: string, now = Date.now(),
): { state: TeachState; error?: string; diff?: CorrectionDiff } {
  const f = s.feedback.find((x) => x.id === feedbackId);
  if (!f) return { state: s, error: `Feedback ${feedbackId} not found.` };
  if (f.thumb !== "down") return { state: s, error: "Only a thumbs-down reply takes a correction; thumbs-up is already approved." };
  if (!correction.trim()) return { state: s, error: "Correction is empty — write the reply the bot should have sent." };
  const diff = diffLines(f.botReply, correction.trim());
  if (!diff.changed) return { state: s, error: "Correction is identical to the original reply — change something or thumb it up.", diff };
  const next = {
    ...s,
    feedback: s.feedback.map((x) => x.id === feedbackId
      ? { ...x, correction: correction.trim(), status: "corrected" as FeedbackStatus, updatedAt: now } : x),
  };
  return { state: next, diff };
}

// ------------------------------------------------------- grounded replay mock

const normalize = (t: string): string =>
  t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const tokens = (t: string): Set<string> => new Set(normalize(t).split(" ").filter(Boolean));
/** Jaccard token overlap, 0..1. Deterministic; ties broken by caller order. */
function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let hit = 0;
  for (const t of a) if (b.has(t)) hit++;
  return hit / (a.size + b.size - hit);
}

export type TeachExample = { feedbackId: string; customerText: string; reply: string; kind: "approved" | "corrected" };

/** Approved replies + corrections, oldest first (stable replay priority). */
export function teachExamples(s: TeachState): TeachExample[] {
  return [...s.feedback]
    .sort((x, y) => x.createdAt - y.createdAt || x.id.localeCompare(y.id))
    .flatMap((f): TeachExample[] =>
      f.thumb === "up" ? [{ feedbackId: f.id, customerText: f.customerText, reply: f.botReply, kind: "approved" }]
      : f.correction ? [{ feedbackId: f.id, customerText: f.customerText, reply: f.correction, kind: "corrected" }]
      : []);
}

export type ReplayResult = {
  text: string;
  source: "correction" | "approved" | "fact" | "clarify";
  /** True when every claim comes from an example/fact, or no claim is made. */
  grounded: true;
  matchedId?: string;
  score: number;
};

export const REPLAY_MATCH_THRESHOLD = 0.5;

/**
 * Deterministic grounded mock reply. Priority: best-matching teach example
 * (exact normalized match always wins; otherwise Jaccard >= threshold, earliest
 * example wins ties) > best keyword-matching fact quoted verbatim > clarify.
 * It never composes new facts, prices or stock.
 */
export function groundedMockReply(
  customerText: string, examples: TeachExample[], facts: GroundFact[] = [],
): ReplayResult {
  const q = tokens(customerText), qNorm = normalize(customerText);
  let best: { ex: TeachExample; score: number } | undefined;
  for (const ex of examples) {
    const score = normalize(ex.customerText) === qNorm && qNorm !== "" ? 1 : overlap(q, tokens(ex.customerText));
    if (score >= REPLAY_MATCH_THRESHOLD && (!best || score > best.score)) best = { ex, score };
  }
  if (best) return {
    text: best.ex.reply, source: best.ex.kind === "corrected" ? "correction" : "approved",
    grounded: true, matchedId: best.ex.feedbackId, score: best.score,
  };
  let bestFact: { fact: GroundFact; score: number } | undefined;
  for (const fact of facts) {
    const score = overlap(q, tokens(fact.keywords.join(" ")));
    const keywordHit = fact.keywords.some((k) => normalize(k) !== "" && qNorm.includes(normalize(k)));
    const s = keywordHit ? Math.max(score, REPLAY_MATCH_THRESHOLD) : score;
    if (s >= REPLAY_MATCH_THRESHOLD && (!bestFact || s > bestFact.score)) bestFact = { fact, score: s };
  }
  if (bestFact) return { text: bestFact.fact.text, source: "fact", grounded: true, matchedId: bestFact.fact.id, score: bestFact.score };
  return {
    text: "Bujhte parini — kon product ba bishoye jante chan bolun. Na parle human agent ke dakchi, guess kore bolbo na.",
    source: "clarify", grounded: true, score: 0,
  };
}

/** Replay one feedback entry's customer text and compare with what it should say. */
export function replayFeedback(s: TeachState, feedbackId: string, facts: GroundFact[] = []) {
  const f = s.feedback.find((x) => x.id === feedbackId);
  if (!f) return { error: `Feedback ${feedbackId} not found.` as string };
  const expected = f.thumb === "up" ? f.botReply : f.correction;
  if (!expected) return { error: "No correction yet — nothing to replay against." as string };
  const actual = groundedMockReply(f.customerText, teachExamples(s), facts);
  return { expected, actual, pass: actual.text === expected, diff: diffLines(expected, actual.text) };
}

// ------------------------------------------------------------ regression suite

export function addRegressionCase(
  s: TeachState, input: Omit<RegressionCase, "id"> & { id?: string },
): { state: TeachState; error?: string; regressionCase?: RegressionCase } {
  if (!input.customerText.trim()) return { state: s, error: "Regression case needs customerText." };
  if (!input.expectIncludes.length && !input.expectExcludes.length)
    return { state: s, error: "Regression case needs expectIncludes and/or expectExcludes." };
  const id = input.id ?? `case-${s.customCases.length + 1}`;
  if (s.customCases.some((c) => c.id === id)) return { state: s, error: `Regression case ${id} already exists.` };
  const regressionCase: RegressionCase = { ...input, id };
  return { state: { ...s, customCases: [...s.customCases, regressionCase] }, regressionCase };
}

/**
 * Derived cases: every example must replay to its approved/corrected reply,
 * and lines a correction removed must not come back. Plus custom cases.
 */
export function buildRegressionSuite(s: TeachState): RegressionCase[] {
  const derived = teachExamples(s).map((ex): RegressionCase => {
    const f = s.feedback.find((x) => x.id === ex.feedbackId)!;
    const removed = ex.kind === "corrected"
      ? diffLines(f.botReply, ex.reply).lines.filter((l) => l.type === "remove").map((l) => l.text)
          .filter((t) => t.trim() && !ex.reply.includes(t))
      : [];
    return {
      id: `teach:${ex.feedbackId}`, customerText: ex.customerText,
      expectIncludes: [ex.reply], expectExcludes: removed, sourceFeedbackId: ex.feedbackId,
    };
  });
  return [...derived, ...s.customCases];
}

export type RegressionResult = {
  total: number; passed: number; failed: number; ok: boolean;
  fingerprint: string;
  cases: { id: string; pass: boolean; actual: string; source: ReplayResult["source"];
           missing: string[]; presentButExcluded: string[] }[];
};

/** Stable FNV-1a fingerprint of everything a publish decision depends on. */
export function draftFingerprint(s: TeachState, instruction: string, facts: GroundFact[] = []): string {
  const material = JSON.stringify({
    instruction,
    examples: teachExamples(s).map((e) => [e.feedbackId, e.customerText, e.reply]),
    cases: s.customCases, facts: facts.map((f) => [f.id, f.keywords, f.text]),
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < material.length; i++) { h ^= material.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export function runRegressionSuite(
  s: TeachState, instruction: string, facts: GroundFact[] = [],
): RegressionResult {
  const examples = teachExamples(s);
  const cases = buildRegressionSuite(s).map((c) => {
    const actual = groundedMockReply(c.customerText, examples, facts);
    const hay = actual.text.toLowerCase();
    const missing = c.expectIncludes.filter((x) => !hay.includes(x.toLowerCase()));
    const presentButExcluded = c.expectExcludes.filter((x) => hay.includes(x.toLowerCase()));
    return { id: c.id, pass: missing.length === 0 && presentButExcluded.length === 0,
             actual: actual.text, source: actual.source, missing, presentButExcluded };
  });
  const passed = cases.filter((c) => c.pass).length;
  return {
    total: cases.length, passed, failed: cases.length - passed,
    ok: cases.length > 0 && passed === cases.length,
    fingerprint: draftFingerprint(s, instruction, facts), cases,
  };
}

// ------------------------------------------------------------- draft + publish

/**
 * Deterministic draft instruction: base + deduped reason-chip rules (chip
 * order) + numbered examples (oldest first). Same state => same draft.
 */
export function buildDraftInstruction(s: TeachState, baseInstruction: string): string {
  const used = new Set(s.feedback.flatMap((f) => f.reasons));
  const rules = REASON_CHIPS.filter((c) => used.has(c.id) && c.rule).map((c) => `- ${c.rule}`);
  const examples = teachExamples(s).map((ex, i) =>
    `${i + 1}. Customer: ${ex.customerText}\n   Reply like: ${ex.reply}`);
  const parts = [baseInstruction.trim()];
  if (rules.length) parts.push(`Learned rules (from operator feedback):\n${rules.join("\n")}`);
  if (examples.length) parts.push(`Approved examples:\n${examples.join("\n")}`);
  return parts.filter(Boolean).join("\n\n");
}

export type PublishGate = { ok: boolean; blockers: string[]; regression: RegressionResult };

/** Publish gate: non-empty draft, no unresolved thumbs-down, suite all-pass. */
export function evaluatePublishGate(
  s: TeachState, instruction: string, facts: GroundFact[] = [],
): PublishGate {
  const blockers: string[] = [];
  if (!instruction.trim()) blockers.push("Instruction draft is empty.");
  const unresolved = s.feedback.filter((f) => f.status === "needs-correction");
  if (unresolved.length)
    blockers.push(`${unresolved.length} thumbs-down repl${unresolved.length === 1 ? "y" : "ies"} still need a correction (${unresolved.map((f) => f.id).join(", ")}).`);
  const regression = runRegressionSuite(s, instruction, facts);
  if (regression.total === 0) blockers.push("Regression suite is empty — teach at least one example or add a case before publishing.");
  else if (!regression.ok)
    blockers.push(`Regression suite failing: ${regression.failed}/${regression.total} case(s) (${regression.cases.filter((c) => !c.pass).map((c) => c.id).join(", ")}).`);
  return { ok: blockers.length === 0, blockers, regression };
}

export type PublishInput = {
  /** Explicit draft; defaults to buildDraftInstruction(state, baseInstruction). */
  draftInstruction?: string;
  baseInstruction?: string;
  voiceStyle?: string;
  disclosure?: string;
  publishedBy?: string;
  facts?: GroundFact[];
};

/**
 * Publish = run the gate (regression is re-run here, never trusted from the
 * caller) and, only if it passes, create the next instruction version data:
 * previous published version becomes superseded, included feedback is marked
 * published. Returns the version object to persist; no I/O happens here.
 */
export function publishInstruction(
  s: TeachState, input: PublishInput = {}, now = Date.now(),
): { state: TeachState; error?: string; blockers?: string[]; version?: InstructionVersion } {
  const instruction = (input.draftInstruction ?? buildDraftInstruction(s, input.baseInstruction ?? "")).trim();
  const gate = evaluatePublishGate(s, instruction, input.facts ?? []);
  if (!gate.ok) return { state: s, error: `Publish blocked: ${gate.blockers.join(" ")}`, blockers: gate.blockers };

  const versionNumber = s.versions.reduce((m, v) => Math.max(m, v.version), 0) + 1;
  const sourceFeedbackIds = teachExamples(s).map((e) => e.feedbackId);
  const version: InstructionVersion = {
    id: `instr-${s.workspaceId}-v${versionNumber}`,
    workspaceId: s.workspaceId,
    version: versionNumber,
    status: "published",
    instruction,
    voiceStyle: input.voiceStyle,
    disclosure: input.disclosure?.trim() || "This is an AI assistant.",
    sourceFeedbackIds,
    regression: { total: gate.regression.total, passed: gate.regression.passed, fingerprint: gate.regression.fingerprint },
    publishedBy: input.publishedBy,
    publishedAt: now,
  };
  const next: TeachState = {
    ...s,
    versions: [...s.versions.map((v) => v.status === "published" ? { ...v, status: "superseded" as const } : v), version],
    feedback: s.feedback.map((f) => sourceFeedbackIds.includes(f.id)
      ? { ...f, status: "published" as FeedbackStatus, publishedInVersion: versionNumber, updatedAt: now } : f),
  };
  return { state: next, version };
}

export const currentInstruction = (s: TeachState): InstructionVersion | undefined =>
  s.versions.find((v) => v.status === "published");
