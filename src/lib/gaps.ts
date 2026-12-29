// P0/P1 gaps from Orion FULL-COMBINED compare (clean-room behaviour only).
// Pure logic; every external action stays credential-gated by callers.
export type PostCommentRule = { postId: string; enabled: boolean; note?: string; keywordPrivate?: string[]; hideWords?: string[]; deleteWords?: string[]; blockWords?: string[] };
export type CommentAction = "off" | "hide" | "delete" | "block" | "private-reply" | "auto-reply";
const has = (text: string, words: string[] = []) => words.some((w) => w && text.toLowerCase().includes(w.toLowerCase()));
/** Precedence: per-post off > block > delete > hide > keyword DM funnel > public reply. */
export function commentAction(text: string, base: { keywordPrivate: string[]; hideWords: string[] }, post?: PostCommentRule): { action: CommentAction; leadIntent: boolean; note?: string } {
  if (post && !post.enabled) return { action: "off", leadIntent: false, note: post.note };
  const leadIntent = has(text, ["price", "dam", "order", "inbox", "দাম", "কিনতে"]);
  if (has(text, post?.blockWords)) return { action: "block", leadIntent: false, note: post?.note };
  if (has(text, post?.deleteWords)) return { action: "delete", leadIntent: false, note: post?.note };
  if (has(text, [...base.hideWords, ...(post?.hideWords ?? [])])) return { action: "hide", leadIntent: false, note: post?.note };
  // Base keyword list is honoured, not just per-post keywords / built-in intent.
  if (leadIntent || has(text, base.keywordPrivate) || has(text, post?.keywordPrivate)) return { action: "private-reply", leadIntent: true, note: post?.note };
  return { action: "auto-reply", leadIntent: false, note: post?.note };
}
/** Fix-reply learning: suggestion only, owner must approve before publish. */
export function fixReplySuggestion(original: string, corrected: string) {
  const changed = original.trim() !== corrected.trim();
  return { status: changed ? "needs_owner_approval" as const : "no_change" as const, original, corrected, autoPublish: false };
}

// Call desk queues (telephony gated elsewhere; this never places a call)
export type CallTask = { id: string; customer: string; phone: string; reason: "order-confirm" | "callback" | "follow-up"; dueAt: number; promisedAt?: number; assignedTo?: string; outcome?: string; createdAt: number };
export function callBucket(task: CallTask, now = Date.now()): "callbacks" | "today" | "to-call" | "old" {
  const day = 86400_000, start = new Date(now).setHours(0, 0, 0, 0);
  if (task.promisedAt && task.promisedAt <= now + day) return "callbacks";
  if (task.dueAt >= start && task.dueAt < start + day) return "today";
  if (task.dueAt < start - 2 * day) return "old";
  return "to-call";
}
export const callQueues = (tasks: CallTask[], now = Date.now()) => {
  const q: Record<string, CallTask[]> = { today: [], "to-call": [], callbacks: [], old: [] };
  for (const t of tasks.filter((x) => !x.outcome)) q[callBucket(t, now)].push(t);
  for (const k of Object.keys(q)) q[k].sort((a, b) => (a.promisedAt ?? a.dueAt) - (b.promisedAt ?? b.dueAt));
  return q;
};
/** Cost estimate only: outbound ৳1/min, order-confirm flat ৳2. No charge here. */
export const callCostEstimateBdt = (reason: CallTask["reason"], minutes: number) =>
  reason === "order-confirm" ? 2 : Math.max(1, Math.ceil(minutes)) * 1;
export const canCall = (role: string, onDuty: boolean) => onDuty && ["owner", "admin", "caller", "agent"].includes(role);

// Unknown-question queue: dedupe, teach draft, resolve. Never auto-publish.
export type UnknownItem = { key: string; question: string; count: number; firstAt: number; lastAt: number; status: "open" | "draft" | "resolved"; draftAnswer?: string };
export function addUnknown(items: UnknownItem[], question: string, now = Date.now()): UnknownItem[] {
  const key = question.toLowerCase().trim().replace(/\s+/g, " ").slice(0, 200);
  if (!key) return items;
  const found = items.find((i) => i.key === key && i.status !== "resolved");
  if (found) return items.map((i) => i === found ? { ...i, count: i.count + 1, lastAt: now } : i);
  return [{ key, question: question.trim().slice(0, 500), count: 1, firstAt: now, lastAt: now, status: "open" }, ...items];
}
export const teachUnknown = (items: UnknownItem[], key: string, draftAnswer: string) =>
  items.map((i) => i.key === key ? { ...i, status: "draft" as const, draftAnswer: draftAnswer.slice(0, 2000) } : i);
export const resolveUnknown = (items: UnknownItem[], key: string) =>
  items.map((i) => i.key === key && i.status === "draft" && i.draftAnswer ? { ...i, status: "resolved" as const } : i);

// Saved replies: limits, variables, conflict suppression, auto-build suggestions
export const SAVED_LIMITS = { shared: 300, personal: 100, messagesPerReply: 5, productsPerReply: 10 };
export function savedReplyGuard(input: { scope: "shared" | "personal"; existing: number; messages: number; products: number; template: string; variables: Record<string, string> }) {
  const errors: string[] = [];
  if (input.existing >= SAVED_LIMITS[input.scope]) errors.push(`${input.scope} limit ${SAVED_LIMITS[input.scope]} reached`);
  if (input.messages > SAVED_LIMITS.messagesPerReply) errors.push(`max ${SAVED_LIMITS.messagesPerReply} messages`);
  if (input.products > SAVED_LIMITS.productsPerReply) errors.push(`max ${SAVED_LIMITS.productsPerReply} products`);
  const needed = [...input.template.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
  const missing = needed.filter((v) => !input.variables[v]?.trim());
  if (missing.length) errors.push(`missing variable: ${missing.join(", ")}`);
  const rendered = errors.length ? null : needed.reduce((t, v) => t.replaceAll(`{{${v}}}`, input.variables[v]), input.template);
  return { ok: errors.length === 0, errors, rendered };
}
/** Exact trigger beats keyword; >1 keyword hit = conflict, suppress auto-answer. */
export function savedMatch<T extends { trigger: string; triggerType?: "exact" | "keyword" }>(query: string, replies: T[]) {
  const q = query.toLowerCase().trim().replace(/[?.!]+$/, "");
  const exact = replies.filter((r) => r.trigger.toLowerCase() === q);
  if (exact.length === 1) return { status: "match" as const, reply: exact[0] };
  if (exact.length > 1) return { status: "conflict" as const, reply: null };
  const hits = replies.filter((r) => (r.triggerType ?? "keyword") === "keyword" && q.includes(r.trigger.toLowerCase()));
  return hits.length === 1 ? { status: "match" as const, reply: hits[0] } : hits.length > 1 ? { status: "conflict" as const, reply: null } : { status: "none" as const, reply: null };
}
/** Auto-build candidates from repeated human replies — suggestion only. */
export function savedCandidates(humanReplies: string[], minCount = 3) {
  const counts = new Map<string, number>();
  for (const r of humanReplies) { const k = r.trim().slice(0, 500); if (k) counts.set(k, (counts.get(k) ?? 0) + 1); }
  return [...counts].filter(([, c]) => c >= minCount).map(([text, count]) => ({ text, count, status: "needs_owner_approval" as const }));
}

// Special-offer gate: discount answers only for listed product codes.
export const specialOfferAllowed = (productCode: string, allowedCodes: string[]) =>
  allowedCodes.map((c) => c.toUpperCase()).includes(productCode.toUpperCase());

// Product landing page config validation (public page uses catalog facts only)
export function landingConfig(input: { slug: string; headline: string; productId: string }) {
  const slug = input.slug.toLowerCase().trim().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  const errors: string[] = [];
  if (!slug) errors.push("slug required");
  if (!input.headline.trim()) errors.push("headline required");
  if (!input.productId) errors.push("product required");
  return { ok: errors.length === 0, errors, slug, path: slug ? `/landing/${slug}` : null };
}

// ---- Scope C: post-rule store, lead record, fix-reply approval, call tasks ----
export type PostRuleStore = Record<string, PostCommentRule>;
export const createPostRuleStore = (rules: PostCommentRule[] = []): PostRuleStore =>
  Object.fromEntries(rules.map((r) => [r.postId, { ...r }]));
export const getPostRule = (store: PostRuleStore, postId?: string) => postId ? store[postId] : undefined;
export const setPostRule = (store: PostRuleStore, rule: PostCommentRule): PostRuleStore =>
  ({ ...store, [rule.postId]: { ...rule } });
export const listPostRules = (store: PostRuleStore) => Object.values(store);

/** Lead record created from a keyword comment (caller persists / callbacks). */
export function commentLeadRecord(input: { pageId?: string; postId?: string; commentId?: string;
  senderId?: string; text: string }, now = Date.now()) {
  return { source: "facebook-comment" as const, stage: "new" as const, status: "new" as const,
    pageId: input.pageId, postId: input.postId, commentId: input.commentId,
    messengerId: input.senderId, interest: input.text.trim().slice(0, 300), createdAt: now };
}

/** Fix-reply approval: publishable only after an explicit owner approval. */
export type FixReplyState = ReturnType<typeof fixReplySuggestion> &
  { decision?: "approved" | "rejected"; decidedBy?: string; publishable: boolean };
export function decideFixReply(s: ReturnType<typeof fixReplySuggestion>, decision: "approved" | "rejected", decidedBy: string): FixReplyState {
  const publishable = s.status === "needs_owner_approval" && decision === "approved" && !!decidedBy.trim();
  return { ...s, decision, decidedBy, publishable,
    status: publishable ? s.status : s.status };
}
export const approveFixReply = (s: ReturnType<typeof fixReplySuggestion>, by: string) => decideFixReply(s, "approved", by);
export const rejectFixReply = (s: ReturnType<typeof fixReplySuggestion>, by: string) => decideFixReply(s, "rejected", by);

let callSeq = 0;
/** Call task creation helper (validates BD mobile; never places a call). */
export function createCallTask(input: { customer: string; phone: string; reason: CallTask["reason"];
  dueAt?: number; promisedAt?: number; assignedTo?: string }, now = Date.now()) {
  const phone = input.phone.replace(/[\s-]/g, "");
  if (!input.customer.trim()) return { ok: false as const, error: "customer required" };
  if (!/^01[3-9]\d{8}$/.test(phone)) return { ok: false as const, error: "valid BD mobile required" };
  const task: CallTask = { id: `call-${++callSeq}`, customer: input.customer.trim().slice(0, 120),
    phone, reason: input.reason, dueAt: input.dueAt ?? now, promisedAt: input.promisedAt,
    assignedTo: input.assignedTo, createdAt: now };
  return { ok: true as const, task };
}
export type CallOutcome = "answered" | "no-answer" | "busy" | "callback" | "order-confirmed";
/** Record an outcome on a task; callback outcome re-queues with a promise. */
export function completeCallTask(tasks: CallTask[], id: string, outcome: CallOutcome,
  opts: { note?: string; callbackAt?: number; now?: number } = {}) {
  const now = opts.now ?? Date.now();
  const task = tasks.find((t) => t.id === id);
  if (!task) return { ok: false as const, error: "task not found", tasks };
  if (task.outcome) return { ok: false as const, error: "outcome already recorded", tasks };
  const done: CallTask & { outcomeAt: number; outcomeNote?: string } =
    { ...task, outcome, outcomeAt: now, outcomeNote: opts.note?.slice(0, 300) };
  let next = tasks.map((t) => t.id === id ? done : t);
  if (outcome === "callback") {
    const again = createCallTask({ customer: task.customer, phone: task.phone, reason: "callback",
      dueAt: opts.callbackAt ?? now + 3600_000, promisedAt: opts.callbackAt ?? now + 3600_000,
      assignedTo: task.assignedTo }, now);
    if (again.ok) next = [again.task, ...next];
  }
  return { ok: true as const, task: done, tasks: next };
}
export const unknownSummary = (items: UnknownItem[]) => ({
  open: items.filter((i) => i.status === "open").length,
  draft: items.filter((i) => i.status === "draft").length,
  resolved: items.filter((i) => i.status === "resolved").length,
  totalAsks: items.reduce((a, i) => a + i.count, 0),
});
