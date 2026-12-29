// Ops2: pure, deterministic operations logic (no I/O, no fetch, no DB).
// Notifications action queue, bulk courier handoff, interest follow-ups,
// broadcast test-send gate, leads, bookings, knowledge search, analytics,
// team presets, announcements/feedback, copilot confirm-cards, gated AI.
// Every write returns a NEW state; callers persist. Times are ms epoch,
// passed in by the caller so behaviour is fully testable. AI features fail
// closed as not_configured without key+model+provider — never faked.
export const HOUR_MS = 3600_000;
export const WINDOW_23H_MS = 23 * HOUR_MS; // safety margin inside Meta 24h
const DAY_MS = 24 * HOUR_MS;

type Err = { error?: string; detail?: string };
const fail = <T extends object>(state: Ops2State, error: string, detail: string, extra?: T) =>
  ({ state, error, detail, ...(extra ?? {}) }) as { state: Ops2State; error: string; detail: string } & T;
function alloc(s: Ops2State, prefix: string) {
  const seq = s.seq + 1;
  return { state: { ...s, seq }, id: `${prefix}-${seq}` };
}
export const csvEscape = (v: unknown) => {
  let t = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; // spreadsheet formula-injection guard
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
/** Phone-safe CSV cell: ="017..." keeps leading zero in Excel/Sheets. */
export const phoneCsvCell = (phone: string) => `="${String(phone).replace(/"/g, "")}"`;
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvEscape).join(",")).join("\n") + "\n";
const clean = (v?: string) => (v ?? "").trim();

// ---------------------------------------------------------------- team ----
export type OpsModule = "notifications" | "courier" | "followups" | "broadcasts" | "leads"
  | "bookings" | "knowledge" | "analytics" | "team" | "announcements" | "copilot";
export const OPS_MODULES: OpsModule[] = ["notifications", "courier", "followups", "broadcasts",
  "leads", "bookings", "knowledge", "analytics", "team", "announcements", "copilot"];
export type Permission = "none" | "view" | "act";
export type TeamPreset = "owner" | "manager" | "agent" | "marketer" | "viewer";
export const TEAM_PRESETS: TeamPreset[] = ["owner", "manager", "agent", "marketer", "viewer"];
const perms = (act: OpsModule[], view: OpsModule[] = []): Record<OpsModule, Permission> =>
  Object.fromEntries(OPS_MODULES.map((m) => [m, act.includes(m) ? "act" : view.includes(m) ? "view" : "none"])) as Record<OpsModule, Permission>;
/** 5 presets, per-module view/act. "act" implies "view". */
export const PRESET_PERMISSIONS: Record<TeamPreset, Record<OpsModule, Permission>> = {
  owner: perms(OPS_MODULES),
  manager: perms(OPS_MODULES.filter((m) => m !== "team"), ["team"]),
  agent: perms(["notifications", "courier", "followups", "leads", "bookings", "copilot"],
    ["broadcasts", "knowledge", "analytics", "announcements"]),
  marketer: perms(["broadcasts", "followups", "knowledge", "announcements", "copilot"],
    ["leads", "analytics", "notifications"]),
  viewer: perms([], OPS_MODULES.filter((m) => m !== "team")),
};
export type TeamMember = {
  id: string; name: string; preset: TeamPreset;
  overrides?: Partial<Record<OpsModule, Permission>>; // per-member, wins over preset
};
export function permissionFor(member: TeamMember, module: OpsModule): Permission {
  return member.overrides?.[module] ?? PRESET_PERMISSIONS[member.preset][module];
}
export function can(member: TeamMember, module: OpsModule, need: "view" | "act"): boolean {
  const p = permissionFor(member, module);
  return need === "view" ? p !== "none" : p === "act";
}
export function addTeamMember(s: Ops2State, input: { name: string; preset: TeamPreset;
  overrides?: TeamMember["overrides"] }): { state: Ops2State; member?: TeamMember } & Err {
  if (!clean(input.name)) return fail(s, "invalid_input", "Member name needed.");
  if (!TEAM_PRESETS.includes(input.preset)) return fail(s, "invalid_input", `Preset must be one of ${TEAM_PRESETS.join("/")}.`);
  const a = alloc(s, "TM");
  const member: TeamMember = { id: a.id, name: clean(input.name), preset: input.preset, overrides: input.overrides };
  return { state: { ...a.state, team: [...s.team, member] }, member };
}

// --------------------------------------------------------- notifications ----
export type Priority = "urgent" | "high" | "normal" | "low";
export const SLA_MS: Record<Priority, number> = {
  urgent: 15 * 60_000, high: HOUR_MS, normal: 4 * HOUR_MS, low: DAY_MS,
};
export type NotifyWhy = "human-requested" | "payment-verify" | "order-issue" | "complaint"
  | "booking" | "low-stock" | "other";
export type ActionItem = {
  id: string;
  who: { customerId: string; name: string; phone?: string };
  why: NotifyWhy; whyDetail: string; refId?: string; conversationId?: string;
  priority: Priority; status: "open" | "done";
  waitingSince: number; slaDueAt: number; createdAt: number;
  assigneeId?: string; assignedAt?: number; doneAt?: number; doneBy?: string;
};
export function createNotification(s: Ops2State, input: {
  customerId: string; name: string; phone?: string; why: NotifyWhy; whyDetail: string;
  refId?: string; conversationId?: string; priority?: Priority; assigneeId?: string;
}, now = Date.now()): { state: Ops2State; item?: ActionItem; deduped?: boolean } & Err {
  if (!clean(input.customerId) || !clean(input.name) || !clean(input.whyDetail))
    return fail(s, "invalid_input", "Who (customerId+name) and whyDetail are required.");
  if (input.assigneeId && !s.team.some((m) => m.id === input.assigneeId))
    return fail(s, "assignee_not_found", "Assignee is not a team member.");
  const dupe = s.notifications.find((n) => n.status === "open" && n.who.customerId === input.customerId
    && n.why === input.why && (n.refId ?? "") === (input.refId ?? ""));
  if (dupe) return { state: s, item: dupe, deduped: true };
  const priority = input.priority ?? "normal";
  const a = alloc(s, "NT");
  const item: ActionItem = {
    id: a.id, who: { customerId: input.customerId, name: clean(input.name), phone: input.phone },
    why: input.why, whyDetail: clean(input.whyDetail), refId: input.refId,
    conversationId: input.conversationId, priority, status: "open",
    waitingSince: now, slaDueAt: now + SLA_MS[priority], createdAt: now,
    assigneeId: input.assigneeId, assignedAt: input.assigneeId ? now : undefined,
  };
  return { state: { ...a.state, notifications: [item, ...s.notifications] }, item };
}
export type QueueEntry = ActionItem & {
  waitingMs: number; overdueMs: number; sla: "ok" | "due-soon" | "breached";
};
const P_WEIGHT: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
/** Open action queue: breached first, then priority, then longest waiting. */
export function actionQueue(s: Ops2State, now = Date.now(),
  opts: { assigneeId?: string; unassignedOnly?: boolean } = {}): QueueEntry[] {
  return s.notifications
    .filter((n) => n.status === "open"
      && (!opts.assigneeId || n.assigneeId === opts.assigneeId)
      && (!opts.unassignedOnly || !n.assigneeId))
    .map((n) => {
      const overdueMs = Math.max(0, now - n.slaDueAt);
      const sla = overdueMs > 0 ? "breached" as const
        : n.slaDueAt - now <= Math.min(15 * 60_000, SLA_MS[n.priority] / 4) ? "due-soon" as const : "ok" as const;
      return { ...n, waitingMs: Math.max(0, now - n.waitingSince), overdueMs, sla };
    })
    .sort((a, b) => Number(b.sla === "breached") - Number(a.sla === "breached")
      || P_WEIGHT[a.priority] - P_WEIGHT[b.priority] || a.waitingSince - b.waitingSince);
}
export function assignNotification(s: Ops2State, id: string, assigneeId: string, now = Date.now()):
  { state: Ops2State; item?: ActionItem } & Err {
  const item = s.notifications.find((n) => n.id === id);
  if (!item) return fail(s, "not_found", "Notification not found.");
  if (item.status === "done") return fail(s, "already_done", "Done items cannot be assigned.");
  if (!s.team.some((m) => m.id === assigneeId)) return fail(s, "assignee_not_found", "Assignee is not a team member.");
  const next = { ...item, assigneeId, assignedAt: now };
  return { state: { ...s, notifications: s.notifications.map((n) => n.id === id ? next : n) }, item: next };
}
export function markNotificationDone(s: Ops2State, id: string, doneBy: string, now = Date.now()):
  { state: Ops2State; item?: ActionItem; withinSla?: boolean } & Err {
  const item = s.notifications.find((n) => n.id === id);
  if (!item) return fail(s, "not_found", "Notification not found.");
  if (item.status === "done") return fail(s, "already_done", "Already marked done.", { item });
  const next: ActionItem = { ...item, status: "done", doneAt: now, doneBy };
  return { state: { ...s, notifications: s.notifications.map((n) => n.id === id ? next : n) },
    item: next, withinSla: now <= item.slaDueAt };
}

// --------------------------------------------------------------- courier ----
export type Courier = "steadfast" | "pathao" | "manual";
export type CourierOrder = {
  id: string; customer: string; phone: string; address: string; zone: string;
  codBdt: number; weightKg?: number; itemSummary?: string;
  courier?: Courier; status: OrderStatus; exportBatchId?: string;
  holdReason?: string; trackingCode?: string; statusHistory?: { status: OrderStatus; at: number; by?: string; note?: string }[];
  items?: { name: string; qty: number; priceBdt: number }[]; deliveryBdt?: number; discountBdt?: number;
};
export type OrderStatus = "pending" | "approved" | "ready-to-ship" | "on-hold" | "exported" | "handed-off" | "in-transit" | "delivered" | "returned" | "cancelled";
export const ORDER_STATUS_LABELS: Record<OrderStatus,string> = { pending:"Pending", approved:"Approved", "ready-to-ship":"Ready to ship", "on-hold":"On hold", exported:"Exported (locked)", "handed-off":"Handed off", "in-transit":"In transit", delivered:"Delivered", returned:"Returned", cancelled:"Cancelled" };
const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending:["approved","on-hold","cancelled"], approved:["ready-to-ship","on-hold","cancelled"],
  "ready-to-ship":["on-hold","exported","cancelled"], "on-hold":["pending","approved","ready-to-ship","cancelled"],
  exported:["handed-off"], "handed-off":["in-transit"], "in-transit":["delivered","returned"],
  delivered:[], returned:["pending"], cancelled:[] };
export function setOrderStatus(s: Ops2State, id: string, status: OrderStatus, now = Date.now(), opts: { by?: string; note?: string } = {}):
  { state: Ops2State; order?: CourierOrder } & Err {
  const o = s.courierOrders.find((x)=>x.id===id);
  if (!o) return fail(s,"not_found","Order not found.");
  if (o.status === status) return { state:s, order:o };
  if (!ORDER_TRANSITIONS[o.status].includes(status))
    return fail(s,"bad_transition",`Order is ${ORDER_STATUS_LABELS[o.status]} — cannot move to ${ORDER_STATUS_LABELS[status]}. Exported orders are locked.`);
  if (status === "on-hold" && !clean(opts.note)) return fail(s,"hold_reason_required","On-hold needs a reason.");
  const next: CourierOrder = { ...o, status, holdReason: status==="on-hold" ? clean(opts.note) : undefined,
    statusHistory:[...(o.statusHistory??[]),{status,at:now,by:opts.by,note:opts.note}] };
  return { state:{...s,courierOrders:s.courierOrders.map((x)=>x.id===id?next:x),
    courierSelection: status==="on-hold"||status==="cancelled" ? s.courierSelection.filter((x)=>x!==id) : s.courierSelection}, order:next };
}
export const bulkSetOrderStatus = (s: Ops2State, ids: string[], status: OrderStatus, now = Date.now(), opts: {by?:string;note?:string}={}) => {
  let state=s; const done:string[]=[]; const skipped:{id:string;reason:string}[]=[];
  for (const id of ids) { const r=setOrderStatus(state,id,status,now,opts); if (r.error) skipped.push({id,reason:r.error}); else {state=r.state;done.push(id);} }
  return { state, done, skipped };
};
export type ExportBatch = {
  id: string; orderIds: string[]; couriers: Courier[]; createdAt: number; createdBy: string;
  status: "locked" | "handed-off"; handedOffAt?: number; csv: string;
};
export function addCourierOrder(s: Ops2State, input: Omit<CourierOrder, "status" | "exportBatchId">):
  { state: Ops2State; order?: CourierOrder } & Err {
  if (!clean(input.id) || !clean(input.customer)) return fail(s, "invalid_input", "Order id and customer needed.");
  if (s.courierOrders.some((o) => o.id === input.id)) return fail(s, "duplicate", "Order already in courier list.");
  if (!(input.codBdt >= 0)) return fail(s, "invalid_input", "COD amount must be >= 0.");
  const order: CourierOrder = { ...input, status: "pending" };
  return { state: { ...s, courierOrders: [...s.courierOrders, order] }, order };
}
/** Bulk-select pending orders. Exported/handed-off orders are locked out. */
export function selectCourierOrders(s: Ops2State, ids: string[]):
  { state: Ops2State; selected: string[]; skipped: { id: string; reason: string }[] } {
  const skipped: { id: string; reason: string }[] = [];
  const selected = [...s.courierSelection];
  for (const id of ids) {
    const o = s.courierOrders.find((x) => x.id === id);
    if (!o) skipped.push({ id, reason: "not_found" });
    else if (["exported","handed-off","in-transit","delivered"].includes(o.status)) skipped.push({ id, reason: "locked_exported" });
    else if (o.status === "on-hold") skipped.push({ id, reason: "on_hold" });
    else if (o.status === "cancelled" || o.status === "returned") skipped.push({ id, reason: o.status });
    else if (!selected.includes(id)) selected.push(id);
  }
  return { state: { ...s, courierSelection: selected }, selected, skipped };
}
export const clearCourierSelection = (s: Ops2State): Ops2State => ({ ...s, courierSelection: [] });
export function assignCourier(s: Ops2State, courier: Courier, ids = s.courierSelection):
  { state: Ops2State; assigned: string[]; skipped: { id: string; reason: string }[] } {
  const skipped: { id: string; reason: string }[] = []; const assigned: string[] = [];
  const courierOrders = s.courierOrders.map((o) => {
    if (!ids.includes(o.id)) return o;
    if (["exported","handed-off","in-transit","delivered","cancelled"].includes(o.status)) { skipped.push({ id: o.id, reason: "locked_exported" }); return o; }
    if (o.status === "on-hold") { skipped.push({ id: o.id, reason: "on_hold" }); return o; }
    assigned.push(o.id); return { ...o, courier };
  });
  for (const id of ids) if (!s.courierOrders.some((o) => o.id === id)) skipped.push({ id, reason: "not_found" });
  return { state: { ...s, courierOrders }, assigned, skipped };
}
export type LabelData = { orderId: string; recipient: string; phone: string; address: string;
  zone: string; codBdt: number; courier: Courier; itemSummary?: string; barcodeText: string };
/** Print-ready label data. No tracking code is invented; barcode = order id. */
export function courierLabels(s: Ops2State, ids = s.courierSelection):
  { labels: LabelData[]; problems: { id: string; reason: string }[] } {
  const labels: LabelData[] = []; const problems: { id: string; reason: string }[] = [];
  for (const id of ids) {
    const o = s.courierOrders.find((x) => x.id === id);
    if (!o) { problems.push({ id, reason: "not_found" }); continue; }
    if (!["approved","ready-to-ship"].includes(o.status)) { problems.push({ id, reason: `status_${o.status}_not_ready` }); continue; }
    if (!o.courier) { problems.push({ id, reason: "courier_not_assigned" }); continue; }
    if (!/^01[3-9]\d{8}$/.test(o.phone.replace(/[\s-]/g, ""))) { problems.push({ id, reason: "bad_phone" }); continue; }
    if (!clean(o.address) || !clean(o.zone)) { problems.push({ id, reason: "missing_address" }); continue; }
    labels.push({ orderId: o.id, recipient: o.customer, phone: o.phone, address: o.address,
      zone: o.zone, codBdt: o.codBdt, courier: o.courier, itemSummary: o.itemSummary, barcodeText: o.id });
  }
  return { labels, problems };
}
/** Export the selection as a locked handoff batch + CSV. Locked orders can
 *  never be re-selected/re-exported, so a parcel cannot be handed off twice. */
export function exportCourierHandoff(s: Ops2State, createdBy: string, now = Date.now()):
  { state: Ops2State; batch?: ExportBatch; problems?: { id: string; reason: string }[] } & Err {
  if (!s.courierSelection.length) return fail(s, "empty_selection", "Select orders before export.");
  const { labels, problems } = courierLabels(s);
  if (problems.length) return fail(s, "label_incomplete", "Fix label problems before export.", { problems });
  const a = alloc(s, "EXP");
  const csv = [["order_id","recipient","phone","address","zone","cod_bdt","courier","items"].join(","),
    ...labels.map((l) => [csvEscape(l.orderId), csvEscape(l.recipient), phoneCsvCell(l.phone), csvEscape(l.address), csvEscape(l.zone), l.codBdt, l.courier, csvEscape(l.itemSummary ?? "")].join(","))].join("\n") + "\n";
  const batch: ExportBatch = { id: a.id, orderIds: labels.map((l) => l.orderId),
    couriers: [...new Set(labels.map((l) => l.courier))], createdAt: now, createdBy, status: "locked", csv };
  return { state: { ...a.state, courierSelection: [], exportBatches: [batch, ...s.exportBatches],
    courierOrders: s.courierOrders.map((o) => batch.orderIds.includes(o.id)
      ? { ...o, status: "exported" as const, exportBatchId: batch.id } : o) }, batch };
}
export function markHandedOff(s: Ops2State, batchId: string, now = Date.now()):
  { state: Ops2State; batch?: ExportBatch } & Err {
  const batch = s.exportBatches.find((b) => b.id === batchId);
  if (!batch) return fail(s, "not_found", "Export batch not found.");
  if (batch.status === "handed-off") return fail(s, "already_handed_off", "Batch already handed off.", { batch });
  const next: ExportBatch = { ...batch, status: "handed-off", handedOffAt: now };
  return { state: { ...s, exportBatches: s.exportBatches.map((b) => b.id === batchId ? next : b),
    courierOrders: s.courierOrders.map((o) => o.exportBatchId === batchId ? { ...o, status: "handed-off" as const } : o) },
    batch: next };
}

// --------------------------------------------------- interest follow-ups ----
export type InterestLevel = "hot" | "warm" | "cold";
export const FOLLOWUP_CAPS: Record<InterestLevel, number> = { hot: 2, warm: 1, cold: 1 };
const FOLLOWUP_AFTER_MS: Record<InterestLevel, number[]> = {
  hot: [2 * HOUR_MS, 18 * HOUR_MS], // 2nd at ~20h, still inside 23h window
  warm: [6 * HOUR_MS], cold: [20 * HOUR_MS],
};
export type Interest = {
  customerId: string; name: string; productId: string; productName: string;
  level: InterestLevel; lastCustomerAt: number; optedOut: boolean;
  sent: number; nextDueAt: number; lastSentAt?: number;
  status: "active" | "completed" | "stopped" | "expired-window"; stopReason?: string;
  signals?: string[]; score?: number; finalOffer?: string; trend?: "rising" | "steady" | "cooling";
  history?: { at: number; signal: string; score: number }[];
};
/** Remember what product a customer showed interest in. Re-interest updates
 *  the product/level and the 23h clock; already-sent count is never reset. */
export function recordInterest(s: Ops2State, input: {
  customerId: string; name: string; productId: string; productName: string;
  level?: InterestLevel; optedOut?: boolean; signals?: string[]; finalOffer?: string;
}, now = Date.now()): { state: Ops2State; interest?: Interest } & Err {
  if (!clean(input.customerId) || !clean(input.productId) || !clean(input.productName))
    return fail(s, "invalid_input", "Customer and product needed.");
  const prev = s.interests.find((i) => i.customerId === input.customerId);
  const sent = prev?.status === "active" ? prev.sent : 0;
  const tier = interestTier(input.signals ?? [], input.level);
  const level = tier.level;
  const interest: Interest = {
    customerId: input.customerId, name: clean(input.name), productId: input.productId,
    productName: clean(input.productName), level, lastCustomerAt: now, signals: input.signals, score: tier.score, finalOffer: input.finalOffer ?? prev?.finalOffer, trend: prev?.score === undefined ? "steady" : tier.score > prev.score ? "rising" : tier.score < prev.score ? "cooling" : "steady", history: [...(prev?.history ?? []), { at: now, signal: (input.signals ?? []).join(",") || level, score: tier.score }],
    optedOut: input.optedOut ?? prev?.optedOut ?? false, sent,
    nextDueAt: now + (FOLLOWUP_AFTER_MS[level][sent] ?? FOLLOWUP_AFTER_MS[level].at(-1)!),
    lastSentAt: prev?.lastSentAt,
    status: sent >= FOLLOWUP_CAPS[level] ? "completed" : "active",
  };
  return { state: { ...s, interests: prev
    ? s.interests.map((i) => i.customerId === input.customerId ? interest : i)
    : [interest, ...s.interests] }, interest };
}
const followupText = (i: Interest) => {
  const isFinal = i.sent + 1 >= FOLLOWUP_CAPS[i.level];
  const base = `Hi ${i.name}! You were looking at ${i.productName} earlier — want the latest price/stock or help ordering?`;
  const offer = isFinal && i.finalOffer ? ` Final offer: ${i.finalOffer}` : "";
  return `${base}${offer} (AI assistant, reply STOP to opt out)`;
};
export const INTEREST_SIGNAL_POINTS: Record<string, number> = { "asked-price":30, "asked-delivery":25, "asked-stock":20, "sent-photo":20, "repeated-visit":15, "clicked-product":10, "browsed":5, "no-reply":0 };
export function interestTier(signals: string[], explicit?: InterestLevel) {
  const score = signals.reduce((a,x)=>a+(INTEREST_SIGNAL_POINTS[x] ?? 0),0);
  const level: InterestLevel = explicit ?? (score >= 40 ? "hot" : score >= 15 ? "warm" : "cold");
  return { level, score, trigger: signals.length ? signals.join(",") : "manual" };
}
export function interestTrend(s: Ops2State, now = Date.now()) {
  const active = s.interests.filter((i)=>i.status==="active");
  const byLevel = { hot:0, warm:0, cold:0 }; for (const i of active) byLevel[i.level]++;
  const recent = s.interests.flatMap((i)=>i.history??[]).filter((h)=>now-h.at<=7*DAY_MS);
  const prev = s.interests.flatMap((i)=>i.history??[]).filter((h)=>now-h.at>7*DAY_MS && now-h.at<=14*DAY_MS);
  return { active: active.length, byLevel, rising: active.filter((i)=>i.trend==="rising").length,
    cooling: active.filter((i)=>i.trend==="cooling").length,
    signals7d: recent.length, signalsPrev7d: prev.length,
    direction: recent.length > prev.length ? "up" : recent.length < prev.length ? "down" : "flat" };
}
/** Due follow-ups: cap not reached, not opted out, due time passed, and the
 *  customer's last message is still inside the 23h window. */
export function dueFollowups(s: Ops2State, now = Date.now()) {
  if (s.followupsEnabled === false) return [];
  return s.interests
    .filter((i) => i.status === "active" && !i.optedOut && i.sent < FOLLOWUP_CAPS[i.level]
      && i.nextDueAt <= now && now - i.lastCustomerAt <= WINDOW_23H_MS)
    .sort((a, b) => a.nextDueAt - b.nextDueAt)
    .map((i) => ({ ...i, text: followupText(i), remaining: FOLLOWUP_CAPS[i.level] - i.sent,
      windowEndsAt: i.lastCustomerAt + WINDOW_23H_MS }));
}
export function markFollowupSent(s: Ops2State, customerId: string, now = Date.now()):
  { state: Ops2State; interest?: Interest; text?: string } & Err {
  if (s.followupsEnabled === false) return fail(s, "followups_off", "Follow-ups switch is OFF — nothing sent.");
  const i = s.interests.find((x) => x.customerId === customerId);
  if (!i) return fail(s, "not_found", "No interest record for customer.");
  if (i.optedOut) return fail(s, "opted_out", "Customer opted out — follow-up blocked.");
  if (i.status !== "active" || i.sent >= FOLLOWUP_CAPS[i.level])
    return fail(s, "cap_reached", `${i.level} follow-up cap (${FOLLOWUP_CAPS[i.level]}) reached or stopped.`);
  if (now - i.lastCustomerAt > WINDOW_23H_MS)
    return fail(s, "window_expired", "Outside the 23h window — do not send.");
  if (i.nextDueAt > now) return fail(s, "not_due", "Follow-up is not due yet.");
  const sent = i.sent + 1;
  const done = sent >= FOLLOWUP_CAPS[i.level];
  const next: Interest = { ...i, sent, lastSentAt: now,
    status: done ? "completed" : "active",
    nextDueAt: done ? i.nextDueAt : i.lastCustomerAt + FOLLOWUP_AFTER_MS[i.level][sent] };
  return { state: { ...s, interests: s.interests.map((x) => x.customerId === customerId ? next : x) },
    interest: next, text: followupText(i) };
}
export function stopInterest(s: Ops2State, customerId: string, reason: string):
  { state: Ops2State; interest?: Interest } & Err {
  const i = s.interests.find((x) => x.customerId === customerId);
  if (!i) return fail(s, "not_found", "No interest record for customer.");
  const next: Interest = { ...i, status: "stopped", stopReason: reason,
    optedOut: reason === "opted-out" ? true : i.optedOut };
  return { state: { ...s, interests: s.interests.map((x) => x.customerId === customerId ? next : x) }, interest: next };
}
/** Sweep: active interests whose 23h window closed become expired-window. */
export function expireFollowups(s: Ops2State, now = Date.now()): { state: Ops2State; expired: string[] } {
  const expired: string[] = [];
  const interests = s.interests.map((i) => {
    if (i.status === "active" && now - i.lastCustomerAt > WINDOW_23H_MS) {
      expired.push(i.customerId); return { ...i, status: "expired-window" as const };
    } return i;
  });
  return { state: expired.length ? { ...s, interests } : s, expired };
}

// ------------------------------------------------------------- broadcast ----
export type BroadcastDraft = {
  id: string; title: string; message: string; segment: string;
  status: "draft" | "test-sent" | "sent"; version: number;
  testVersion?: number; testSentAt?: number; testRecipient?: string;
  sentAt?: number; recipientCount?: number; createdAt: number;
  audience?: BroadcastAudience; cards?: BroadcastCard[]; offer?: string; offerExpiresAt?: number;
};
export type BroadcastAudience = { segment: string; tags?: string[]; minOrders?: number; pageId?: string; inWindowOnly: true };
export type BroadcastCard = { title: string; subtitle?: string; imageUrl?: string; buttons: { label: string; payload: string }[] };
export function createBroadcast(s: Ops2State, input: { title: string; message: string; segment: string;
  audience?: Omit<BroadcastAudience,"inWindowOnly">; cards?: BroadcastCard[]; offer?: string; offerExpiresAt?: number },
  now = Date.now()): { state: Ops2State; broadcast?: BroadcastDraft } & Err {
  if (s.broadcastsEnabled === false) return fail(s, "broadcasts_off", "Broadcast switch is OFF — draft not created.");
  if (!clean(input.title) || !clean(input.message) || !clean(input.segment))
    return fail(s, "invalid_input", "Title, message and segment needed.");
  for (const c of input.cards ?? []) {
    if (!clean(c.title) || !c.buttons?.length || c.buttons.length > 3 || c.buttons.some((b)=>!clean(b.label)||!clean(b.payload)))
      return fail(s, "invalid_card", "Each card needs a title and 1–3 buttons with label+payload.");
    if (c.imageUrl && !/^https:\/\//.test(c.imageUrl)) return fail(s, "invalid_card", "Card image must be an https URL.");
  }
  const a = alloc(s, "BC");
  const broadcast: BroadcastDraft = { id: a.id, title: clean(input.title), message: clean(input.message),
    segment: clean(input.segment), status: "draft", version: 1, createdAt: now,
    audience: { segment: clean(input.segment), tags: input.audience?.tags, minOrders: input.audience?.minOrders, pageId: input.audience?.pageId, inWindowOnly: true },
    cards: input.cards, offer: input.offer ? clean(input.offer) : undefined, offerExpiresAt: input.offerExpiresAt };
  return { state: { ...a.state, broadcasts: [broadcast, ...s.broadcasts] }, broadcast };
}
/** Editing after a test-send invalidates the test (version bump). */
export function editBroadcast(s: Ops2State, id: string, message: string):
  { state: Ops2State; broadcast?: BroadcastDraft } & Err {
  const b = s.broadcasts.find((x) => x.id === id);
  if (!b) return fail(s, "not_found", "Broadcast not found.");
  if (b.status === "sent") return fail(s, "already_sent", "Sent broadcasts cannot be edited.");
  if (!clean(message)) return fail(s, "invalid_input", "Message needed.");
  const next: BroadcastDraft = { ...b, message: clean(message), version: b.version + 1, status: "draft" };
  return { state: { ...s, broadcasts: s.broadcasts.map((x) => x.id === id ? next : x) }, broadcast: next };
}
export function recordBroadcastTestSend(s: Ops2State, id: string, testRecipient: string, now = Date.now()):
  { state: Ops2State; broadcast?: BroadcastDraft } & Err {
  const b = s.broadcasts.find((x) => x.id === id);
  if (!b) return fail(s, "not_found", "Broadcast not found.");
  if (b.status === "sent") return fail(s, "already_sent", "Broadcast already sent.");
  if (!clean(testRecipient)) return fail(s, "invalid_input", "Test recipient needed (send the test to yourself first).");
  if (/\{\{[^}]+\}\}/.test(b.message)) return fail(s, "unresolved_placeholder", "Message still has {{placeholders}}.");
  const next: BroadcastDraft = { ...b, status: "test-sent", testVersion: b.version, testSentAt: now, testRecipient: clean(testRecipient) };
  return { state: { ...s, broadcasts: s.broadcasts.map((x) => x.id === id ? next : x) }, broadcast: next };
}
/** The gate: a broadcast may only go out after a test-send of the CURRENT
 *  message version. Pure check — the actual send stays with the channel. */
export function broadcastGate(s: Ops2State, id: string): { ok: boolean; reason?: string } {
  if (s.broadcastsEnabled === false) return { ok: false, reason: "broadcasts_off" };
  const b = s.broadcasts.find((x) => x.id === id);
  if (!b) return { ok: false, reason: "not_found" };
  if (b.status === "sent") return { ok: false, reason: "already_sent" };
  if (b.testVersion !== b.version || !b.testSentAt) return { ok: false, reason: "test_send_required" };
  if (/\{\{[^}]+\}\}/.test(b.message)) return { ok: false, reason: "unresolved_placeholder" };
  return { ok: true };
}
export function markBroadcastSent(s: Ops2State, id: string, recipientCount: number, now = Date.now()):
  { state: Ops2State; broadcast?: BroadcastDraft } & Err {
  const gate = broadcastGate(s, id);
  if (!gate.ok) return fail(s, gate.reason!, gate.reason === "test_send_required"
    ? "Send a test of the current message before broadcasting." : `Broadcast blocked: ${gate.reason}.`);
  if (!(recipientCount > 0)) return fail(s, "no_recipients", "Segment has no recipients.");
  const b = s.broadcasts.find((x) => x.id === id)!;
  const next: BroadcastDraft = { ...b, status: "sent", sentAt: now, recipientCount };
  return { state: { ...s, broadcasts: s.broadcasts.map((x) => x.id === id ? next : x) }, broadcast: next };
}

// ----------------------------------------------------------------- leads ----
export const LEAD_STAGES = ["new", "contacted", "qualified", "proposal", "won", "lost"] as const;
export type LeadStage = typeof LEAD_STAGES[number];
export const LOSS_REASONS = ["price", "no-response", "bought-elsewhere", "not-interested", "wrong-number", "other"] as const;
export type LossReason = typeof LOSS_REASONS[number];
export type Lead = {
  id: string; name: string; phone: string; interest: string; source: string;
  stage: LeadStage; valueBdt?: number; lossReason?: LossReason; lossNote?: string;
  nextActionAt?: number; createdAt: number; updatedAt: number;
  starred?: boolean; pageId?: string; memberId?: string; channel?: string;
  lastTouchedAt?: number; snoozedUntil?: number;
  timeline?: { at: number; kind: string; text: string; by?: string }[];
};
export const LEAD_STAGE_LABELS: Record<LeadStage,string> = { new:"New", contacted:"Follow-up", qualified:"Qualified", proposal:"Proposal", won:"Won", lost:"Lost" };
export type LeadPageSwitch = { pageId: string; enabled: boolean };
const OPEN_STAGES: LeadStage[] = ["new", "contacted", "qualified", "proposal"];
export function createLead(s: Ops2State, input: { name: string; phone: string; interest: string;
  source?: string; valueBdt?: number; nextActionAt?: number; pageId?: string; memberId?: string; channel?: string; force?: boolean }, now = Date.now()):
  { state: Ops2State; lead?: Lead; deduped?: boolean; duplicateWarning?: string } & Err {
  // Per-page lead capture switch: default OFF for every page.
  if (input.pageId && !(s.leadPages ?? []).some((x)=>x.pageId===input.pageId && x.enabled))
    return fail(s, "lead_page_off", `Lead capture for page ${input.pageId} is OFF (default) — enable it first.`);
  if (!clean(input.name) || !clean(input.interest)) return fail(s, "invalid_input", "Name and interest needed.");
  const phone = input.phone.replace(/[\s-]/g, "");
  if (!/^01[3-9]\d{8}$/.test(phone)) return fail(s, "bad_phone", "Valid BD mobile needed (01XXXXXXXXX).");
  const dupe = s.leads.find((l) => l.phone === phone && OPEN_STAGES.includes(l.stage));
  if (dupe && !input.force) return { state: s, lead: dupe, deduped: true,
    duplicateWarning: `Duplicate warning: open lead ${dupe.id} (${dupe.name}, ${LEAD_STAGE_LABELS[dupe.stage]}) already has this phone. Pass force to create anyway.` };
  const a = alloc(s, "LD");
  const lead: Lead = { id: a.id, name: clean(input.name), phone, interest: clean(input.interest),
    source: input.source ?? "manual", stage: "new", valueBdt: input.valueBdt,
    nextActionAt: input.nextActionAt, createdAt: now, updatedAt: now, starred: false,
    pageId: input.pageId, memberId: input.memberId, channel: input.channel ?? input.source ?? "manual",
    timeline: [{ at: now, kind: "created", text: `Lead created via ${input.channel ?? input.source ?? "manual"}${input.pageId ? ` (page ${input.pageId})` : ""}`, by: input.memberId }] };
  return { state: { ...a.state, leads: [lead, ...s.leads] }, lead };
}
export function moveLead(s: Ops2State, id: string, stageIn: LeadStage | "follow-up", now = Date.now(),
  opts: { lossReason?: LossReason; lossNote?: string; nextActionAt?: number } = {}):
  { state: Ops2State; lead?: Lead } & Err {
  const stage = (stageIn === "follow-up" ? "contacted" : stageIn) as LeadStage; // renamed stage alias
  const lead = s.leads.find((l) => l.id === id);
  if (!lead) return fail(s, "not_found", "Lead not found.");
  if (!LEAD_STAGES.includes(stage)) return fail(s, "invalid_stage", `Stage must be one of ${LEAD_STAGES.join("/")}.`);
  if (!OPEN_STAGES.includes(lead.stage))
    return fail(s, "terminal_stage", `Lead is ${lead.stage}; reopen it explicitly before moving.`);
  if (stage === "lost") {
    if (!opts.lossReason || !LOSS_REASONS.includes(opts.lossReason))
      return fail(s, "loss_reason_required", `Lost leads need a reason: ${LOSS_REASONS.join("/")}.`);
    if (opts.lossReason === "other" && !clean(opts.lossNote))
      return fail(s, "loss_reason_required", "Loss reason 'other' needs a note.");
  }
  const next: Lead = { ...lead, stage, updatedAt: now, lastTouchedAt: now,
    timeline: [...(lead.timeline ?? []), { at: now, kind: "stage", text: `${LEAD_STAGE_LABELS[lead.stage]} → ${LEAD_STAGE_LABELS[stage]}${stage==="lost" ? ` (${opts.lossReason})` : ""}` }],
    lossReason: stage === "lost" ? opts.lossReason : undefined,
    lossNote: stage === "lost" ? opts.lossNote : undefined,
    nextActionAt: OPEN_STAGES.includes(stage) ? (opts.nextActionAt ?? lead.nextActionAt) : undefined };
  return { state: { ...s, leads: s.leads.map((l) => l.id === id ? next : l) }, lead: next };
}
export function reopenLead(s: Ops2State, id: string, now = Date.now()):
  { state: Ops2State; lead?: Lead } & Err {
  const lead = s.leads.find((l) => l.id === id);
  if (!lead) return fail(s, "not_found", "Lead not found.");
  if (OPEN_STAGES.includes(lead.stage)) return fail(s, "not_terminal", "Lead is already open.");
  const next: Lead = { ...lead, stage: "contacted", lossReason: undefined, lossNote: undefined, updatedAt: now };
  return { state: { ...s, leads: s.leads.map((l) => l.id === id ? next : l) }, lead: next };
}
/** Today's queue: open leads due by end of day (UTC day of `now`; shift `now`
 *  for local tz) or with no next action. Overdue first, hottest stage first. */
export function dailyLeadQueue(s: Ops2State, now = Date.now()) {
  const eod = now - (now % DAY_MS) + DAY_MS - 1;
  const weight: Record<string, number> = { proposal: 0, qualified: 1, contacted: 2, new: 3 };
  return s.leads
    .filter((l) => OPEN_STAGES.includes(l.stage) && !(l.snoozedUntil && l.snoozedUntil > now) && (l.nextActionAt === undefined || l.nextActionAt <= eod))
    .map((l) => ({ ...l, overdue: l.nextActionAt !== undefined && l.nextActionAt < now,
      needsAction: l.nextActionAt === undefined }))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue)
      || weight[a.stage] - weight[b.stage] || (a.nextActionAt ?? a.createdAt) - (b.nextActionAt ?? b.createdAt));
}
export function leadsCsv(s: Ops2State, stage?: LeadStage): string {
  const rows = s.leads.filter((l) => !stage || l.stage === stage)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((l) => [l.id, l.name, phoneCsvCell(l.phone), l.interest, l.stage, l.source, l.valueBdt ?? "",
      l.lossReason ?? "", l.lossNote ?? "", new Date(l.createdAt).toISOString(),
      l.nextActionAt ? new Date(l.nextActionAt).toISOString() : ""]);
  return toCsv([["id", "name", "phone", "interest", "stage", "source", "value_bdt",
    "loss_reason", "loss_note", "created_at", "next_action_at"], ...rows]);
}
export function lossReasonSummary(s: Ops2State): Record<LossReason, number> {
  const out = Object.fromEntries(LOSS_REASONS.map((r) => [r, 0])) as Record<LossReason, number>;
  for (const l of s.leads) if (l.stage === "lost" && l.lossReason) out[l.lossReason]++;
  return out;
}

// -------------------------------------------------------------- bookings ----
export type Booking = {
  id: string; customer: string; phone: string; service: string; resourceId: string;
  startAt: number; durationMin: number; advanceBdt: number; advancePaidBdt: number;
  advanceVerifiedAt?: number; status: "proposed" | "confirmed" | "declined" | "cancelled" | "no-show" | "completed";
  declineReason?: string; reminderDueAt?: number; reminderSentAt?: number; createdAt: number;
  priceBdt?: number; serial?: number; note?: string; code?: string; advanceTxnId?: string;
  history?: { at: number; kind: string; text: string }[];
};
const overlaps = (a: Booking, startAt: number, durationMin: number) =>
  startAt < a.startAt + a.durationMin * 60_000 && a.startAt < startAt + durationMin * 60_000;
export function proposeBooking(s: Ops2State, input: {
  customer: string; phone: string; service: string; resourceId?: string;
  startAt: number; durationMin?: number; advanceBdt?: number; priceBdt?: number; note?: string;
}, now = Date.now()): { state: Ops2State; booking?: Booking; warnings?: string[] } & Err {
  if (!clean(input.customer) || !clean(input.service)) return fail(s, "invalid_input", "Customer and service needed.");
  if (!/^01[3-9]\d{8}$/.test(input.phone.replace(/[\s-]/g, ""))) return fail(s, "bad_phone", "Valid BD mobile needed.");
  if (!(input.startAt > now)) return fail(s, "start_in_past", "Booking start must be in the future.");
  const durationMin = input.durationMin ?? 60;
  if (!(durationMin >= 5 && durationMin <= 24 * 60)) return fail(s, "invalid_input", "Duration must be 5min–24h.");
  const resourceId = input.resourceId ?? clean(input.service);
  const clash = s.bookings.find((b) => b.resourceId === resourceId && b.status === "confirmed"
    && overlaps(b, input.startAt, durationMin));
  if (clash) return fail(s, "slot_taken", `Confirmed booking ${clash.id} overlaps this slot.`);
  const a = alloc(s, "BK");
  const dayKey = dhakaDayKeyOf(input.startAt);
  const serial = s.bookings.filter((b)=>dhakaDayKeyOf(b.startAt)===dayKey).length + 1;
  const booking: Booking = { id: a.id, customer: clean(input.customer), phone: input.phone,
    service: clean(input.service), resourceId, startAt: input.startAt, durationMin,
    advanceBdt: Math.max(0, input.advanceBdt ?? 0), advancePaidBdt: 0,
    status: "proposed", createdAt: now, priceBdt: Math.max(0, input.priceBdt ?? 0),
    serial, note: input.note ? clean(input.note) : undefined,
    code: `BK-${dayKey.replace(/-/g,"")}-${String(serial).padStart(3,"0")}`,
    history: [{ at: now, kind: "proposed", text: "Booking proposed — human confirms, never auto-confirmed." }] };
  return { state: { ...a.state, bookings: [booking, ...s.bookings] }, booking, warnings: bookingWarnings(input, now) };
}
export function verifyAdvance(s: Ops2State, id: string, paidBdt: number, now = Date.now(), txnId?: string):
  { state: Ops2State; booking?: Booking } & Err {
  const b = s.bookings.find((x) => x.id === id);
  if (!b) return fail(s, "not_found", "Booking not found.");
  if (b.status !== "proposed") return fail(s, "not_proposed", `Booking is ${b.status}.`);
  if (b.advanceBdt > 0 && paidBdt < b.advanceBdt)
    return fail(s, "advance_short", `Advance ৳${b.advanceBdt} required, ৳${paidBdt} received.`);
  if (b.advanceBdt > 0 && !clean(txnId) && !b.advanceTxnId && paidBdt > 0 && txnId !== undefined)
    return fail(s, "txn_id_required", "Advance transaction ID required to verify.");
  const next: Booking = { ...b, advancePaidBdt: paidBdt, advanceVerifiedAt: now, advanceTxnId: clean(txnId) || b.advanceTxnId,
    history: [...(b.history ?? []), { at: now, kind: "advance", text: `Advance ৳${paidBdt} verified${txnId ? ` (txn ${txnId})` : ""}` }] };
  return { state: { ...s, bookings: s.bookings.map((x) => x.id === id ? next : x) }, booking: next };
}
export function confirmBooking(s: Ops2State, id: string, now = Date.now()):
  { state: Ops2State; booking?: Booking } & Err {
  const b = s.bookings.find((x) => x.id === id);
  if (!b) return fail(s, "not_found", "Booking not found.");
  if (b.status !== "proposed") return fail(s, "not_proposed", `Booking is ${b.status}.`);
  if (b.advanceBdt > 0 && !b.advanceVerifiedAt)
    return fail(s, "advance_unverified", "Verify the advance payment before confirming.");
  const clash = s.bookings.find((x) => x.id !== id && x.resourceId === b.resourceId
    && x.status === "confirmed" && overlaps(x, b.startAt, b.durationMin));
  if (clash) return fail(s, "slot_taken", `Confirmed booking ${clash.id} overlaps this slot.`);
  const next: Booking = { ...b, status: "confirmed",
    reminderDueAt: Math.max(now, b.startAt - DAY_MS) }; // remind 24h ahead, or now if sooner
  return { state: { ...s, bookings: s.bookings.map((x) => x.id === id ? next : x) }, booking: next };
}
export function declineBooking(s: Ops2State, id: string, reason: string):
  { state: Ops2State; booking?: Booking } & Err {
  const b = s.bookings.find((x) => x.id === id);
  if (!b) return fail(s, "not_found", "Booking not found.");
  if (b.status !== "proposed") return fail(s, "not_proposed", `Only proposed bookings can be declined (is ${b.status}); cancel instead.`);
  if (!clean(reason)) return fail(s, "reason_required", "Decline reason needed so the customer can be told why.");
  const next: Booking = { ...b, status: "declined", declineReason: clean(reason) };
  return { state: { ...s, bookings: s.bookings.map((x) => x.id === id ? next : x) }, booking: next };
}
export function cancelBooking(s: Ops2State, id: string, reason?: string):
  { state: Ops2State; booking?: Booking } & Err {
  const b = s.bookings.find((x) => x.id === id);
  if (!b) return fail(s, "not_found", "Booking not found.");
  if (b.status === "declined" || b.status === "cancelled") return fail(s, "already_closed", `Booking is ${b.status}.`);
  const next: Booking = { ...b, status: "cancelled", declineReason: reason ? clean(reason) : b.declineReason };
  return { state: { ...s, bookings: s.bookings.map((x) => x.id === id ? next : x) }, booking: next };
}
/** Confirmed bookings whose reminder is due (and start not yet passed). */
export function dueBookingReminders(s: Ops2State, now = Date.now()): Booking[] {
  return s.bookings.filter((b) => b.status === "confirmed" && !b.reminderSentAt
    && b.reminderDueAt !== undefined && b.reminderDueAt <= now && now < b.startAt)
    .sort((a, b) => a.startAt - b.startAt);
}
export function markReminderSent(s: Ops2State, id: string, now = Date.now()):
  { state: Ops2State; booking?: Booking } & Err {
  const b = s.bookings.find((x) => x.id === id);
  if (!b) return fail(s, "not_found", "Booking not found.");
  if (b.reminderSentAt) return fail(s, "already_sent", "Reminder already sent.", { booking: b });
  if (!dueBookingReminders(s, now).some((x) => x.id === id))
    return fail(s, "not_due", "Reminder is not due (or booking not confirmed / already started).");
  const next: Booking = { ...b, reminderSentAt: now };
  return { state: { ...s, bookings: s.bookings.map((x) => x.id === id ? next : x) }, booking: next };
}

// ------------------------------------------------------------- knowledge ----
export type KnowledgeChunk = { id: string; docId: string; index: number; text: string };
export type KnowledgeDoc = { id: string; title: string; uploadedAt: number; chunks: KnowledgeChunk[] };
const STOP = new Set(["the", "a", "an", "is", "are", "to", "of", "for", "and", "or", "in", "on", "ki", "koto"]);
export const tokenize = (text: string): string[] =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length >= 2 && !STOP.has(t));
/** Split uploaded text into overlapping chunks (paragraph/sentence aware). */
export function chunkText(text: string, maxChars = 600, overlapChars = 80): string[] {
  const max = Math.max(100, maxChars);
  const overlap = Math.max(0, Math.min(overlapChars, Math.floor(max / 2)));
  const units: string[] = [];
  for (const para of text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)) {
    if (para.length <= max) { units.push(para); continue; }
    for (const sent of para.split(/(?<=[.!?।])\s+/)) {
      if (sent.length <= max) units.push(sent);
      else for (let i = 0; i < sent.length; i += max) units.push(sent.slice(i, i + max));
    }
  }
  const chunks: string[] = []; let cur = "";
  const flush = () => { if (cur.trim()) chunks.push(cur.trim()); };
  for (const u of units) {
    if (cur && cur.length + 1 + u.length > max) {
      flush();
      const tail = overlap ? cur.slice(-overlap) : "";
      const cut = tail.indexOf(" ");
      cur = (cut > 0 ? tail.slice(cut + 1) + " " : "") + u;
    } else cur = cur ? `${cur} ${u}` : u;
  }
  flush();
  return chunks;
}
export function uploadKnowledge(s: Ops2State, input: { title: string; text: string },
  now = Date.now(), opts: { maxChars?: number; overlapChars?: number } = {}):
  { state: Ops2State; doc?: KnowledgeDoc } & Err {
  if (!clean(input.title)) return fail(s, "invalid_input", "Document title needed.");
  if (!clean(input.text)) return fail(s, "empty_text", "Uploaded text is empty — nothing indexed.");
  if (input.text.length > 200_000) return fail(s, "too_large", "Text over 200k chars; split the upload.");
  const a = alloc(s, "KB");
  const doc: KnowledgeDoc = { id: a.id, title: clean(input.title), uploadedAt: now,
    chunks: chunkText(input.text, opts.maxChars, opts.overlapChars)
      .map((text, index) => ({ id: `${a.id}#${index}`, docId: a.id, index, text })) };
  return { state: { ...a.state, knowledge: [doc, ...s.knowledge] }, doc };
}
export function removeKnowledge(s: Ops2State, docId: string): { state: Ops2State } & Err {
  if (!s.knowledge.some((d) => d.id === docId)) return fail(s, "not_found", "Document not found.");
  return { state: { ...s, knowledge: s.knowledge.filter((d) => d.id !== docId) } };
}
/** Inverted index term -> chunk ids (derived, never stored). */
export function buildKnowledgeIndex(docs: KnowledgeDoc[]): Map<string, string[]> {
  const idx = new Map<string, string[]>();
  for (const d of docs) for (const c of d.chunks)
    for (const term of new Set(tokenize(`${d.title} ${c.text}`))) {
      const list = idx.get(term) ?? []; list.push(c.id); idx.set(term, list);
    }
  return idx;
}
export type KnowledgeHit = { docId: string; title: string; chunkId: string; snippet: string; score: number };
export function searchKnowledge(s: Ops2State, query: string, limit = 5): KnowledgeHit[] {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length) return [];
  const hits: KnowledgeHit[] = [];
  for (const d of s.knowledge) {
    const titleTerms = new Set(tokenize(d.title));
    for (const c of d.chunks) {
      const body = tokenize(c.text);
      let score = 0;
      for (const t of terms) {
        score += body.filter((x) => x === t).length;
        if (titleTerms.has(t)) score += 3;
      }
      if (!score) continue;
      const at = Math.max(0, ...terms.map((t) => {
        const i = c.text.toLowerCase().indexOf(t); return i < 0 ? 0 : i;
      }).filter((i) => i > 0), 0);
      const start = Math.max(0, at - 60);
      hits.push({ docId: d.id, title: d.title, chunkId: c.id, score,
        snippet: (start ? "…" : "") + c.text.slice(start, start + 180) });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, Math.max(1, limit));
}
/** Admin "test search": does this question find the expected document? */
export function testKnowledge(s: Ops2State, query: string, expectedDocId?: string) {
  const hits = searchKnowledge(s, query, 5);
  const top = hits[0] ?? null;
  return { query, hits, top, pass: !!top && (!expectedDocId || top.docId === expectedDocId) };
}

// ------------------------------------------------------------- analytics ----
export type AnalyticsRecord = {
  id: string; startedAt: number;
  firstReplyAt?: number; firstReplyBy?: "ai" | "agent";
  resolvedAt?: number; resolvedBy?: "ai" | "agent"; // ai + resolved = resolved-alone
  agentId?: string;
};
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);
function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}
export function computeAnalytics(records: AnalyticsRecord[], opts: { tzOffsetMinutes?: number } = {}) {
  const offset = (opts.tzOffsetMinutes ?? 0) * 60_000;
  const hourly = new Array(24).fill(0) as number[];
  for (const r of records) hourly[new Date(r.startedAt + offset).getUTCHours()]++;
  const peakCount = Math.max(0, ...hourly);
  const peakHour = records.length ? hourly.indexOf(peakCount) : null;
  const resolved = records.filter((r) => r.resolvedAt !== undefined);
  const resolvedAlone = resolved.filter((r) => r.resolvedBy === "ai").length;
  const replyMs = records.filter((r) => r.firstReplyAt !== undefined)
    .map((r) => Math.max(0, r.firstReplyAt! - r.startedAt)).sort((a, b) => a - b);
  const agents = new Map<string, { agentId: string; conversations: number; resolved: number; replyMs: number[] }>();
  for (const r of records) {
    if (!r.agentId) continue;
    const a = agents.get(r.agentId) ?? { agentId: r.agentId, conversations: 0, resolved: 0, replyMs: [] };
    a.conversations++;
    if (r.resolvedAt !== undefined && r.resolvedBy === "agent") a.resolved++;
    if (r.firstReplyAt !== undefined && r.firstReplyBy === "agent")
      a.replyMs.push(Math.max(0, r.firstReplyAt - r.startedAt));
    agents.set(r.agentId, a);
  }
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return {
    total: records.length, hourly, peakHour, peakCount,
    resolved: resolved.length, resolvedAlone,
    resolvedAloneRate: pct(resolvedAlone, resolved.length), // % of resolved, AI-only
    firstReply: { count: replyMs.length, avgMs: avg(replyMs),
      medianMs: quantile(replyMs, 0.5), p90Ms: quantile(replyMs, 0.9),
      byAi: records.filter((r) => r.firstReplyBy === "ai").length,
      byAgent: records.filter((r) => r.firstReplyBy === "agent").length },
    agentVsTeam: {
      team: { conversations: records.length, resolved: resolved.length,
        resolvedByAgents: resolved.filter((r) => r.resolvedBy === "agent").length,
        resolvedByAi: resolvedAlone },
      agents: [...agents.values()]
        .map((a) => ({ agentId: a.agentId, conversations: a.conversations, resolved: a.resolved,
          resolveRate: pct(a.resolved, a.conversations), avgFirstReplyMs: avg(a.replyMs) }))
        .sort((a, b) => b.resolved - a.resolved || b.conversations - a.conversations),
    },
  };
}

// ----------------------------------------------- announcements / feedback ----
export type Announcement = {
  id: string; title: string; body: string; audience: "all" | "team" | "customers";
  status: "draft" | "published" | "archived"; startsAt: number; endsAt?: number; createdBy: string;
};
export function createAnnouncement(s: Ops2State, input: {
  title: string; body: string; audience?: Announcement["audience"];
  startsAt?: number; endsAt?: number; createdBy: string;
}, now = Date.now()): { state: Ops2State; announcement?: Announcement } & Err {
  if (!clean(input.title) || !clean(input.body)) return fail(s, "invalid_input", "Title and body needed.");
  const startsAt = input.startsAt ?? now;
  if (input.endsAt !== undefined && input.endsAt <= startsAt)
    return fail(s, "invalid_window", "End must be after start.");
  const a = alloc(s, "AN");
  const announcement: Announcement = { id: a.id, title: clean(input.title), body: clean(input.body),
    audience: input.audience ?? "all", status: "draft", startsAt, endsAt: input.endsAt, createdBy: input.createdBy };
  return { state: { ...a.state, announcements: [announcement, ...s.announcements] }, announcement };
}
export function publishAnnouncement(s: Ops2State, id: string):
  { state: Ops2State; announcement?: Announcement } & Err {
  const a = s.announcements.find((x) => x.id === id);
  if (!a) return fail(s, "not_found", "Announcement not found.");
  if (a.status === "published") return fail(s, "already_published", "Already published.", { announcement: a });
  if (a.status === "archived") return fail(s, "archived", "Archived announcements cannot be published.");
  const next: Announcement = { ...a, status: "published" };
  return { state: { ...s, announcements: s.announcements.map((x) => x.id === id ? next : x) }, announcement: next };
}
export function archiveAnnouncement(s: Ops2State, id: string):
  { state: Ops2State; announcement?: Announcement } & Err {
  const a = s.announcements.find((x) => x.id === id);
  if (!a) return fail(s, "not_found", "Announcement not found.");
  const next: Announcement = { ...a, status: "archived" };
  return { state: { ...s, announcements: s.announcements.map((x) => x.id === id ? next : x) }, announcement: next };
}
export const activeAnnouncements = (s: Ops2State, now = Date.now(),
  audience?: Announcement["audience"]): Announcement[] =>
  s.announcements.filter((a) => a.status === "published" && a.startsAt <= now
    && (a.endsAt === undefined || now < a.endsAt)
    && (!audience || a.audience === "all" || a.audience === audience));

export type Feedback = {
  id: string; from: string; rating: number; text: string; refId?: string;
  status: "new" | "reviewed" | "actioned"; at: number;
};
export function submitFeedback(s: Ops2State, input: { from: string; rating: number; text: string; refId?: string },
  now = Date.now()): { state: Ops2State; feedback?: Feedback } & Err {
  if (!clean(input.from) || !clean(input.text)) return fail(s, "invalid_input", "From and text needed.");
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5)
    return fail(s, "invalid_rating", "Rating must be a whole number 1–5.");
  const a = alloc(s, "FB");
  const feedback: Feedback = { id: a.id, from: clean(input.from), rating: input.rating,
    text: clean(input.text), refId: input.refId, status: "new", at: now };
  return { state: { ...a.state, feedback: [feedback, ...s.feedback] }, feedback };
}
export function triageFeedback(s: Ops2State, id: string, status: Feedback["status"]):
  { state: Ops2State; feedback?: Feedback } & Err {
  const f = s.feedback.find((x) => x.id === id);
  if (!f) return fail(s, "not_found", "Feedback not found.");
  const next: Feedback = { ...f, status };
  return { state: { ...s, feedback: s.feedback.map((x) => x.id === id ? next : x) }, feedback: next };
}
export function feedbackSummary(s: Ops2State) {
  const byRating: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const f of s.feedback) byRating[f.rating]++;
  return { total: s.feedback.length, byRating,
    avgRating: s.feedback.length
      ? Math.round((s.feedback.reduce((a, f) => a + f.rating, 0) / s.feedback.length) * 10) / 10 : null,
    unreviewed: s.feedback.filter((f) => f.status === "new").length };
}

// --------------------------------------------------------------- copilot ----
export type CopilotAction =
  | { kind: "assign-notification"; notificationId: string; assigneeId: string }
  | { kind: "mark-notification-done"; notificationId: string }
  | { kind: "move-lead"; leadId: string; stage: LeadStage; lossReason?: LossReason }
  | { kind: "decline-booking"; bookingId: string; reason: string }
  | { kind: "publish-announcement"; announcementId: string }
  | { kind: "stop-followup"; customerId: string; reason: string };
export type CopilotProposal = {
  id: string; action: CopilotAction; summary: string;
  status: "proposed" | "confirmed" | "applied" | "rejected" | "expired" | "failed";
  createdAt: number; expiresAt: number; confirmedBy?: string; appliedAt?: number; error?: string;
};
export const COPILOT_CARD_TTL_MS = 15 * 60_000;
function copilotSummary(s: Ops2State, a: CopilotAction): string | null {
  switch (a.kind) {
    case "assign-notification": {
      const n = s.notifications.find((x) => x.id === a.notificationId);
      const m = s.team.find((x) => x.id === a.assigneeId);
      return n && m ? `Assign ${n.id} (${n.who.name}: ${n.whyDetail}) to ${m.name}` : null;
    }
    case "mark-notification-done": {
      const n = s.notifications.find((x) => x.id === a.notificationId);
      return n ? `Mark ${n.id} (${n.who.name}: ${n.whyDetail}) done` : null;
    }
    case "move-lead": {
      const l = s.leads.find((x) => x.id === a.leadId);
      return l ? `Move lead ${l.name} (${l.interest}) ${l.stage} → ${a.stage}${a.lossReason ? ` (${a.lossReason})` : ""}` : null;
    }
    case "decline-booking": {
      const b = s.bookings.find((x) => x.id === a.bookingId);
      return b ? `Decline booking ${b.id} (${b.customer}, ${b.service}): ${a.reason}` : null;
    }
    case "publish-announcement": {
      const an = s.announcements.find((x) => x.id === a.announcementId);
      return an ? `Publish announcement "${an.title}" to ${an.audience}` : null;
    }
    case "stop-followup": {
      const i = s.interests.find((x) => x.customerId === a.customerId);
      return i ? `Stop ${i.level} follow-ups for ${i.name} (${i.productName}): ${a.reason}` : null;
    }
  }
}
/** Copilot writes are confirm-cards: propose -> confirm -> apply.
 *  Proposing NEVER mutates the target; applying unconfirmed is refused. */
export function proposeCopilotWrite(s: Ops2State, action: CopilotAction, now = Date.now()):
  { state: Ops2State; proposal?: CopilotProposal } & Err {
  const summary = copilotSummary(s, action);
  if (!summary) return fail(s, "target_not_found", "Copilot target does not exist — nothing proposed.");
  const a = alloc(s, "CP");
  const proposal: CopilotProposal = { id: a.id, action, summary, status: "proposed",
    createdAt: now, expiresAt: now + COPILOT_CARD_TTL_MS };
  return { state: { ...a.state, copilotProposals: [proposal, ...s.copilotProposals] }, proposal };
}
const setProposal = (s: Ops2State, p: CopilotProposal): Ops2State =>
  ({ ...s, copilotProposals: s.copilotProposals.map((x) => x.id === p.id ? p : x) });
export function confirmCopilotWrite(s: Ops2State, id: string, confirmedBy: string, now = Date.now()):
  { state: Ops2State; proposal?: CopilotProposal } & Err {
  const p = s.copilotProposals.find((x) => x.id === id);
  if (!p) return fail(s, "not_found", "Proposal not found.");
  if (p.status !== "proposed") return fail(s, "not_proposed", `Proposal is ${p.status}.`, { proposal: p });
  if (now > p.expiresAt) {
    const expired = { ...p, status: "expired" as const };
    return fail(setProposal(s, expired), "proposal_expired", "Confirm-card expired; ask copilot again.", { proposal: expired });
  }
  const next: CopilotProposal = { ...p, status: "confirmed", confirmedBy };
  return { state: setProposal(s, next), proposal: next };
}
export function rejectCopilotWrite(s: Ops2State, id: string):
  { state: Ops2State; proposal?: CopilotProposal } & Err {
  const p = s.copilotProposals.find((x) => x.id === id);
  if (!p) return fail(s, "not_found", "Proposal not found.");
  if (p.status === "applied") return fail(s, "already_applied", "Applied proposals cannot be rejected.", { proposal: p });
  const next: CopilotProposal = { ...p, status: "rejected" };
  return { state: setProposal(s, next), proposal: next };
}
export function applyCopilotWrite(s: Ops2State, id: string, now = Date.now()):
  { state: Ops2State; proposal?: CopilotProposal } & Err {
  const p = s.copilotProposals.find((x) => x.id === id);
  if (!p) return fail(s, "not_found", "Proposal not found.");
  if (p.status === "proposed")
    return fail(s, "confirm_required", "Confirm the card before applying — copilot never writes directly.", { proposal: p });
  if (p.status !== "confirmed") return fail(s, "not_confirmed", `Proposal is ${p.status}.`, { proposal: p });
  if (now > p.expiresAt) {
    const expired = { ...p, status: "expired" as const };
    return fail(setProposal(s, expired), "proposal_expired", "Confirm-card expired; ask copilot again.", { proposal: expired });
  }
  const a = p.action;
  const r = a.kind === "assign-notification" ? assignNotification(s, a.notificationId, a.assigneeId, now)
    : a.kind === "mark-notification-done" ? markNotificationDone(s, a.notificationId, p.confirmedBy ?? "copilot", now)
    : a.kind === "move-lead" ? moveLead(s, a.leadId, a.stage, now, { lossReason: a.lossReason })
    : a.kind === "decline-booking" ? declineBooking(s, a.bookingId, a.reason)
    : a.kind === "publish-announcement" ? publishAnnouncement(s, a.announcementId)
    : stopInterest(s, a.customerId, a.reason);
  if (r.error) {
    const failed: CopilotProposal = { ...p, status: "failed", error: r.error };
    return fail(setProposal(s, failed), r.error, r.detail ?? "Apply failed.", { proposal: failed });
  }
  const applied: CopilotProposal = { ...p, status: "applied", appliedAt: now };
  return { state: setProposal(r.state, applied), proposal: applied };
}
/** Read-only copilot answers from live state. No writes, no invented facts. */
export function copilotAnswer(s: Ops2State, query: string, now = Date.now()):
  { answer: string; facts: Record<string, number | string> } {
  const q = query.toLowerCase();
  if (/(queue|notification|waiting|sla|action)/.test(q)) {
    const queue = actionQueue(s, now);
    const breached = queue.filter((x) => x.sla === "breached").length;
    const unassigned = queue.filter((x) => !x.assigneeId).length;
    return { facts: { open: queue.length, breached, unassigned },
      answer: `${queue.length} open action item(s), ${breached} past SLA, ${unassigned} unassigned.` +
        (queue[0] ? ` Next: ${queue[0].who.name} — ${queue[0].whyDetail} (waiting ${Math.round(queue[0].waitingMs / 60_000)} min).` : "") };
  }
  if (/(lead|pipeline)/.test(q)) {
    const due = dailyLeadQueue(s, now);
    const byStage = Object.fromEntries(LEAD_STAGES.map((st) => [st, s.leads.filter((l) => l.stage === st).length]));
    return { facts: { ...byStage, dueToday: due.length },
      answer: `${due.length} lead(s) in today's queue. Stages: ${LEAD_STAGES.map((st) => `${st} ${byStage[st]}`).join(", ")}.` };
  }
  if (/(follow|interest)/.test(q)) {
    const due = dueFollowups(s, now);
    return { facts: { due: due.length, active: s.interests.filter((i) => i.status === "active").length },
      answer: `${due.length} interest follow-up(s) due now inside the 23h window.` };
  }
  if (/(booking|reminder)/.test(q)) {
    const due = dueBookingReminders(s, now);
    const proposed = s.bookings.filter((b) => b.status === "proposed").length;
    return { facts: { remindersDue: due.length, proposed },
      answer: `${proposed} proposed booking(s) awaiting decision, ${due.length} reminder(s) due.` };
  }
  if (/(broadcast|test)/.test(q)) {
    const blocked = s.broadcasts.filter((b) => b.status !== "sent" && !broadcastGate(s, b.id).ok).length;
    return { facts: { drafts: s.broadcasts.filter((b) => b.status !== "sent").length, blockedByGate: blocked },
      answer: `${blocked} broadcast(s) blocked by the test-send gate.` };
  }
  if (/(feedback|rating)/.test(q)) {
    const f = feedbackSummary(s);
    return { facts: { total: f.total, unreviewed: f.unreviewed, avgRating: f.avgRating ?? "none" },
      answer: `${f.total} feedback item(s), avg rating ${f.avgRating ?? "—"}, ${f.unreviewed} unreviewed.` };
  }
  return { facts: {}, answer: "I can answer about the action queue, leads, follow-ups, bookings, broadcasts or feedback. Writes need a confirm-card." };
}

// -------------------------------------------------------------------- AI ----
export type AiConfig = { apiKey?: string; model?: string };
export type AiProvider = (req: { kind: "rewrite" | "match"; system: string; user: string }) => Promise<string>;
export const aiConfigured = (c: AiConfig, provider?: AiProvider) =>
  Boolean(clean(c.apiKey) && clean(c.model) && provider);
const extractLinks = (t: string) =>
  (t.match(/https?:\/\/[^\s)\]}"']+/gi) ?? []).map((u) => u.replace(/[.,;!?]+$/, "").toLowerCase());
const extractNumbers = (t: string) =>
  (t.replace(/https?:\/\/[^\s)\]}"']+/gi, " ").match(/\d[\d,]*(?:\.\d+)?%?/g) ?? [])
    .map((n) => { const pctSign = n.endsWith("%"); const v = parseFloat(n.replace(/,/g, ""));
      return `${v}${pctSign ? "%" : ""}`; });
function multisetDiff(a: string[], b: string[]): string[] {
  const counts = new Map<string, number>();
  for (const x of b) counts.set(x, (counts.get(x) ?? 0) + 1);
  const out: string[] = [];
  for (const x of a) { const c = counts.get(x) ?? 0; if (c) counts.set(x, c - 1); else out.push(x); }
  return out;
}
/** Number/link guard: a rewrite must keep every number and link exactly
 *  (multiset-equal; 1,450 == 1450) and invent none. */
export function guardNumbersAndLinks(original: string, rewritten: string):
  { ok: boolean; addedNumbers: string[]; removedNumbers: string[]; addedLinks: string[]; removedLinks: string[] } {
  const addedNumbers = multisetDiff(extractNumbers(rewritten), extractNumbers(original));
  const removedNumbers = multisetDiff(extractNumbers(original), extractNumbers(rewritten));
  const addedLinks = multisetDiff(extractLinks(rewritten), extractLinks(original));
  const removedLinks = multisetDiff(extractLinks(original), extractLinks(rewritten));
  return { ok: !addedNumbers.length && !removedNumbers.length && !addedLinks.length && !removedLinks.length,
    addedNumbers, removedNumbers, addedLinks, removedLinks };
}
export async function rewriteWithAi(config: AiConfig, text: string, provider?: AiProvider,
  opts: { tone?: string } = {}): Promise<
  { ok: boolean; text?: string; error?: string; detail?: string; guard?: ReturnType<typeof guardNumbersAndLinks> }> {
  if (!clean(text)) return { ok: false, error: "invalid_input", detail: "Text needed." };
  if (!aiConfigured(config, provider))
    return { ok: false, error: "not_configured", detail: "No AI key/model/provider configured — rewrite unavailable, original kept.", text };
  let out: string;
  try {
    out = await provider!({ kind: "rewrite",
      system: `Rewrite in a ${opts.tone ?? "friendly, clear"} tone. Keep every number, price, phone and link EXACTLY as given. Do not add facts.`,
      user: text });
  } catch { return { ok: false, error: "provider_error", detail: "AI provider failed — original kept.", text }; }
  if (!clean(out)) return { ok: false, error: "provider_error", detail: "AI returned empty text — original kept.", text };
  const guard = guardNumbersAndLinks(text, out);
  if (!guard.ok) return { ok: false, error: "guard_violation", guard, text,
    detail: "Rewrite changed numbers/links — blocked, original kept." };
  return { ok: true, text: clean(out), guard };
}
export type MatchCandidate = { id: string; name: string; priceBdt?: number };
/** Deterministic keyword match (no AI) — always available, honestly labelled. */
export function matchCandidates(query: string, candidates: MatchCandidate[], limit = 3) {
  const terms = new Set(tokenize(query));
  return candidates.map((c) => ({ ...c,
      score: tokenize(c.name).filter((t) => terms.has(t)).length }))
    .filter((c) => c.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}
export async function matchWithAi(config: AiConfig, query: string, candidates: MatchCandidate[],
  provider?: AiProvider): Promise<{ ok: boolean; candidate?: MatchCandidate; error?: string; detail?: string }> {
  if (!clean(query) || !candidates.length) return { ok: false, error: "invalid_input", detail: "Query and candidates needed." };
  if (!aiConfigured(config, provider))
    return { ok: false, error: "not_configured", detail: "No AI key/model/provider configured — AI match unavailable." };
  let out: string;
  try {
    out = await provider!({ kind: "match",
      system: "Reply with ONLY the id of the best-matching candidate, or NONE.",
      user: `Customer asked: ${query}\nCandidates:\n${candidates.map((c) => `${c.id}: ${c.name}${c.priceBdt ? ` (৳${c.priceBdt})` : ""}`).join("\n")}` });
  } catch { return { ok: false, error: "provider_error", detail: "AI provider failed." }; }
  const hit = candidates.find((c) => new RegExp(`\\b${c.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(out));
  if (!hit) return { ok: false, error: "guard_violation",
    detail: "AI reply named no known candidate id — blocked, nothing matched." };
  return { ok: true, candidate: hit };
}

// ----------------------------------------------------------------- state ----
export type Ops2State = {
  seq: number; team: TeamMember[]; notifications: ActionItem[];
  courierOrders: CourierOrder[]; courierSelection: string[]; exportBatches: ExportBatch[];
  interests: Interest[]; broadcasts: BroadcastDraft[]; leads: Lead[]; bookings: Booking[];
  knowledge: KnowledgeDoc[]; announcements: Announcement[]; feedback: Feedback[];
  copilotProposals: CopilotProposal[];
  followupsEnabled?: boolean; broadcastsEnabled?: boolean; leadPages?: LeadPageSwitch[];
};
export function fixtureOps2(now = Date.now()): Ops2State {
  let s: Ops2State = { seq: 100, team: [], notifications: [], courierOrders: [], courierSelection: [],
    exportBatches: [], interests: [], broadcasts: [], leads: [], bookings: [], knowledge: [],
    announcements: [], feedback: [], copilotProposals: [],
    followupsEnabled: true, broadcastsEnabled: true, leadPages: [] };
  for (const [name, preset] of [["Owner (demo)", "owner"], ["Manager (demo)", "manager"],
    ["Agent (demo)", "agent"], ["Marketer (demo)", "marketer"], ["Viewer (demo)", "viewer"]] as [string, TeamPreset][])
    s = addTeamMember(s, { name, preset }).state;
  s = createNotification(s, { customerId: "cu1", name: "Rahim (demo)", phone: "01700000001",
    why: "human-requested", whyDetail: "Asked to talk to a human about delivery",
    priority: "high", assigneeId: s.team[2].id }, now - 30 * 60_000).state;
  s = createNotification(s, { customerId: "cu2", name: "Fatema (demo)",
    why: "payment-verify", whyDetail: "Sent advance payment screenshot, verify amount",
    priority: "urgent" }, now - 20 * 60_000).state; // already past 15m SLA
  s = addCourierOrder(s, { id: "ORD-DEMO-1", customer: "Fatema (demo)", phone: "01700000002",
    address: "House 1, Road 2, Dhanmondi", zone: "Dhaka", codBdt: 1510, itemSummary: "Wireless earbuds x1" }).state;
  s = addCourierOrder(s, { id: "ORD-DEMO-2", customer: "Karim (demo)", phone: "01700000003",
    address: "Village road, Cumilla", zone: "Outside Dhaka", codBdt: 2960, itemSummary: "Smart watch x1" }).state;
  s = setOrderStatus(s, "ORD-DEMO-1", "approved", now).state;
  s = setOrderStatus(s, "ORD-DEMO-1", "ready-to-ship", now).state;
  s = setOrderStatus(s, "ORD-DEMO-2", "approved", now).state;
  s = recordInterest(s, { customerId: "cu1", name: "Rahim (demo)", productId: "p1",
    productName: "Wireless earbuds", level: "hot" }, now - 3 * HOUR_MS).state;
  s = recordInterest(s, { customerId: "cu3", name: "Karim (demo)", productId: "p2",
    productName: "Smart watch", level: "warm" }, now - HOUR_MS).state;
  s = createBroadcast(s, { title: "Eid offer (demo)", segment: "buyers",
    message: "Eid offer: up to 20% off selected items. Reply to order! (AI assistant, STOP to opt out)" }, now).state;
  s = createLead(s, { name: "Rahim (demo)", phone: "01700000001", interest: "Wireless earbuds",
    source: "Messenger (simulated)", nextActionAt: now - HOUR_MS }, now - DAY_MS).state;
  s = createLead(s, { name: "Nusrat (demo)", phone: "01700000004", interest: "Smart watch",
    source: "Messenger (simulated)" }, now - 2 * HOUR_MS).state;
  s = proposeBooking(s, { customer: "Fatema (demo)", phone: "01700000002", service: "Product demo call",
    startAt: now + DAY_MS, durationMin: 30, advanceBdt: 200 }, now).state;
  s = uploadKnowledge(s, { title: "Delivery policy (demo)",
    text: "Delivery inside Dhaka takes 1-2 days and costs 60 taka. Delivery outside Dhaka takes 2-4 days and costs 120 taka.\n\nCash on delivery is available everywhere. Customers can check the parcel in front of the delivery person before paying." }, now).state;
  const ann = createAnnouncement(s, { title: "Eid hours (demo)", body: "Support is open 10am-10pm during Eid week.",
    audience: "customers", createdBy: s.team[0].id }, now);
  s = publishAnnouncement(ann.state, ann.announcement!.id).state;
  s = submitFeedback(s, { from: "Fatema (demo)", rating: 5, text: "Fast delivery, product as described." }, now - HOUR_MS).state;
  return s;
}

/* ---- Scope B additions: switches, courier orchestration, leads, bookings ---- */
export function dhakaDayKeyOf(at: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(at));
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export const setFollowupsSwitch = (s: Ops2State, enabled: boolean): Ops2State => ({ ...s, followupsEnabled: enabled });
export const setBroadcastsSwitch = (s: Ops2State, enabled: boolean): Ops2State => ({ ...s, broadcastsEnabled: enabled });
export function setLeadPageSwitch(s: Ops2State, pageId: string, enabled: boolean): Ops2State {
  const rest = (s.leadPages ?? []).filter((x) => x.pageId !== pageId);
  return { ...s, leadPages: [...rest, { pageId, enabled }] };
}
export const leadPageEnabled = (s: Ops2State, pageId: string) =>
  (s.leadPages ?? []).some((x) => x.pageId === pageId && x.enabled); // default OFF

/** Bulk courier orchestration: assign + label-check + (gated) provider
 *  handoff plan. Without courier credentials nothing is sent/created and
 *  orders stay ready-to-ship; manual export remains the handoff path. */
export function bulkCourierOrchestration(s: Ops2State, ids: string[], courier: Courier,
  env: Record<string, string | undefined> = {}, now = Date.now()) {
  const configured = courier === "manual" ? true
    : courier === "steadfast" ? Boolean(env.STEADFAST_API_KEY && env.STEADFAST_SECRET_KEY)
    : Boolean(env.PATHAO_CLIENT_ID && env.PATHAO_CLIENT_SECRET && env.PATHAO_ACCESS_TOKEN);
  let state = selectCourierOrders(s, ids).state;
  const assigned = assignCourier(state, courier, ids); state = assigned.state;
  const { labels, problems } = courierLabels(state, ids);
  return { state, courier, configured, gated: !configured,
    status: configured ? "ready_for_provider_call" : "not_configured",
    detail: configured ? "Credentials present — provider call still made by the server adapter, not here; no consignment claimed."
      : `${courier} not connected — bulk handoff gated, no consignment created, orders unchanged. Use manual export handoff.`,
    readyIds: labels.map((l) => l.orderId), problems, skipped: assigned.skipped, at: now };
}
/** Pathao auth flow stub (gated): describes steps, never fetches, never
 *  returns a token. Real OAuth needs owner client credentials + store id. */
export function pathaoAuthFlow(env: Record<string, string | undefined> = {}) {
  const missing = ["PATHAO_CLIENT_ID","PATHAO_CLIENT_SECRET","PATHAO_USERNAME","PATHAO_PASSWORD","PATHAO_STORE_ID"].filter((k) => !env[k]);
  return { provider: "pathao", status: "not_configured_stub", missing,
    steps: ["Owner creates Pathao merchant + API client", "POST /aladdin/api/v1/issue-token (client_id/secret/username/password)", "Store access+refresh token server-side only", "Create order with Bearer token + store_id", "Verify tracking code before marking handed-off"],
    detail: missing.length ? `Missing env: ${missing.join(", ")}. No auth attempted.` : "Credentials present but auth flow is a gated stub — no token requested, nothing faked." };
}
export function markInTransit(s: Ops2State, batchId: string, now = Date.now()): { state: Ops2State; moved?: string[]; skipped?: {id:string;reason:string}[] } & Err {
  const batch = s.exportBatches.find((b) => b.id === batchId);
  if (!batch) return fail(s, "not_found", "Export batch not found.");
  let state = s; const moved: string[] = []; const skipped: {id:string;reason:string}[] = [];
  for (const id of batch.orderIds) {
    const r = setOrderStatus(state, id, "in-transit", now);
    if (r.error) skipped.push({ id, reason: r.error }); else { state = r.state; moved.push(id); }
  }
  return { state, moved, skipped };
}
/** Invoice print data (A4) for an order; totals from items when present. */
export function invoicePrintData(o: CourierOrder) {
  const items = o.items?.length ? o.items : [{ name: o.itemSummary ?? "Order items", qty: 1, priceBdt: o.codBdt }];
  const subtotal = items.reduce((a, i) => a + i.qty * i.priceBdt, 0);
  const deliveryBdt = o.deliveryBdt ?? 0, discountBdt = o.discountBdt ?? 0;
  return { page: { size: "A4", widthMm: 210, heightMm: 297 }, invoiceNo: `INV-${o.id}`, orderId: o.id,
    status: o.status, statusLabel: ORDER_STATUS_LABELS[o.status], recipient: o.customer,
    phone: o.phone, address: o.address, zone: o.zone, courier: o.courier ?? null,
    trackingCode: o.trackingCode ?? null, items, subtotalBdt: subtotal, deliveryBdt, discountBdt,
    totalBdt: o.items?.length ? subtotal + deliveryBdt - discountBdt : o.codBdt, codBdt: o.codBdt,
    note: o.trackingCode ? "" : "No courier tracking code yet — none invented." };
}
export const labelPrintData = (s: Ops2State, ids = s.courierSelection) => courierLabels(s, ids);

/** Active broadcast offer text for the agent's context (so replies honour
 *  the offer), only for test-passed/sent, unexpired offers. */
export function broadcastOfferAgentContext(s: Ops2State, now = Date.now()): string | null {
  if (s.broadcastsEnabled === false) return null;
  const b = s.broadcasts.find((x) => x.offer && (x.status === "sent" || x.status === "test-sent")
    && (!x.offerExpiresAt || now < x.offerExpiresAt));
  return b ? `Active broadcast offer (${b.title}): ${b.offer}. Mention only if relevant; do not invent extra discount.` : null;
}
export function resolveBroadcastAudience<T extends { id: string; tags?: string[]; totalOrders?: number; optedOut?: boolean; lastCustomerAt: number }>(
  customers: T[], audience: BroadcastAudience, now = Date.now()): { recipients: T[]; excluded: number } {
  const pool = customers.filter((c) =>
    (!audience.tags?.length || audience.tags.some((t) => (c.tags ?? []).includes(t)))
    && (audience.minOrders === undefined || (c.totalOrders ?? 0) >= audience.minOrders));
  const recipients = pool.filter((c) => !c.optedOut && now - c.lastCustomerAt <= WINDOW_23H_MS);
  return { recipients, excluded: pool.length - recipients.length };
}

/* leads suite */
export const toggleLeadStar = (s: Ops2State, id: string): Ops2State =>
  ({ ...s, leads: s.leads.map((l) => l.id === id ? { ...l, starred: !l.starred } : l) });
export function snoozeLead(s: Ops2State, id: string, until: number, now = Date.now()) {
  const lead = s.leads.find((l) => l.id === id);
  if (!lead) return fail(s, "not_found", "Lead not found.");
  if (!(until > now)) return fail(s, "invalid_input", "Snooze time must be in the future.");
  const next: Lead = { ...lead, snoozedUntil: until, nextActionAt: until, updatedAt: now,
    timeline: [...(lead.timeline ?? []), { at: now, kind: "snooze", text: `Snoozed until ${new Date(until).toISOString()}` }] };
  return { state: { ...s, leads: s.leads.map((l) => l.id === id ? next : l) }, lead: next };
}
export function addLeadTimeline(s: Ops2State, id: string, text: string, by?: string, now = Date.now()) {
  const lead = s.leads.find((l) => l.id === id);
  if (!lead) return fail(s, "not_found", "Lead not found.");
  if (!clean(text)) return fail(s, "invalid_input", "Note text needed.");
  const next: Lead = { ...lead, lastTouchedAt: now, updatedAt: now,
    timeline: [...(lead.timeline ?? []), { at: now, kind: "note", text: clean(text), by }] };
  return { state: { ...s, leads: s.leads.map((l) => l.id === id ? next : l) }, lead: next };
}
export const leadDetail = (s: Ops2State, id: string) => {
  const lead = s.leads.find((l) => l.id === id);
  return lead ? { ...lead, stageLabel: LEAD_STAGE_LABELS[lead.stage], timeline: [...(lead.timeline ?? [])].sort((a,b)=>a.at-b.at) } : null;
};
export function searchLeads(s: Ops2State, q: string, filters: { stage?: LeadStage | "follow-up"; starred?: boolean; pageId?: string; memberId?: string; channel?: string; untouchedOnly?: boolean } = {}, now = Date.now()) {
  const needle = q.trim().toLowerCase();
  const stage = filters.stage === "follow-up" ? "contacted" : filters.stage;
  return s.leads.filter((l) =>
    (!needle || `${l.name} ${l.phone} ${l.interest} ${l.id}`.toLowerCase().includes(needle))
    && (!stage || l.stage === stage) && (!filters.starred || l.starred)
    && (!filters.pageId || l.pageId === filters.pageId) && (!filters.memberId || l.memberId === filters.memberId)
    && (!filters.channel || l.channel === filters.channel)
    && (!filters.untouchedOnly || isUntouchedLead(l, now)));
}
export const isUntouchedLead = (l: Lead, now = Date.now()) =>
  OPEN_STAGES.includes(l.stage) && !l.lastTouchedAt && now - l.createdAt >= 24 * HOUR_MS;
export function leadStats(s: Ops2State, now = Date.now()) {
  const byStage = Object.fromEntries(LEAD_STAGES.map((st) => [st, s.leads.filter((l) => l.stage === st).length])) as Record<LeadStage, number>;
  const won = byStage.won, lost = byStage.lost;
  return { total: s.leads.length, byStage, stageLabels: LEAD_STAGE_LABELS,
    starred: s.leads.filter((l) => l.starred).length,
    untouched: s.leads.filter((l) => isUntouchedLead(l, now)).length,
    snoozed: s.leads.filter((l) => l.snoozedUntil && l.snoozedUntil > now).length,
    results: { won, lost, winRatePct: won + lost ? Math.round((won / (won + lost)) * 1000) / 10 : 0,
      wonValueBdt: s.leads.filter((l) => l.stage === "won").reduce((a,l)=>a+(l.valueBdt??0),0) },
    byChannel: Object.fromEntries([...new Set(s.leads.map((l)=>l.channel ?? l.source))].map((c)=>[c, s.leads.filter((l)=>(l.channel ?? l.source)===c).length])),
    byMember: Object.fromEntries([...new Set(s.leads.map((l)=>l.memberId ?? "unassigned"))].map((m)=>[m, s.leads.filter((l)=>(l.memberId ?? "unassigned")===m).length])) };
}
/** Dhaka-calendar-day buckets for the last N days (oldest first). */
export function leadDailyBucketsDhaka(s: Ops2State, days = 7, now = Date.now()) {
  const buckets: { day: string; created: number; won: number; lost: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = dhakaDayKeyOf(now - i * DAY_MS);
    const inDay = s.leads.filter((l) => dhakaDayKeyOf(l.createdAt) === day);
    buckets.push({ day, created: inDay.length, won: inDay.filter((l)=>l.stage==="won").length, lost: inDay.filter((l)=>l.stage==="lost").length });
  }
  return buckets;
}
export function exportLeads(s: Ops2State, opts: { member?: TeamMember; stage?: LeadStage; starredOnly?: boolean; maskPhone?: boolean; format?: "csv" } = {}) {
  if (opts.member && !can(opts.member, "leads", "act"))
    return { error: "forbidden", detail: "Lead export needs leads 'act' permission (viewer/marketer-view cannot export phones)." };
  let leads = s.leads.filter((l) => (!opts.stage || l.stage === opts.stage) && (!opts.starredOnly || l.starred));
  leads = [...leads].sort((a,b)=>a.createdAt-b.createdAt);
  const rows = leads.map((l) => [l.id, l.name, opts.maskPhone ? `${l.phone.slice(0,5)}***${l.phone.slice(-3)}` : phoneCsvCell(l.phone),
    l.interest, LEAD_STAGE_LABELS[l.stage], l.channel ?? l.source, l.pageId ?? "", l.memberId ?? "", l.starred ? "starred" : "", l.valueBdt ?? ""]);
  const csv = [["id","name","phone","interest","stage","channel","page_id","member_id","star","value_bdt"].join(","),
    ...rows.map((r) => r.map((c,i) => i === 2 && !opts.maskPhone ? c : csvEscape(c)).join(","))].join("\n") + "\n";
  return { csv, count: leads.length, masked: Boolean(opts.maskPhone) };
}

/* bookings suite */
export function bookingWarnings(input: { startAt: number; advanceBdt?: number; priceBdt?: number }, now = Date.now()): string[] {
  const w: string[] = [];
  if (input.startAt <= now) w.push("Start time is in the past.");
  if (input.startAt - now > 24 * HOUR_MS) w.push("Booking is more than 24h away — reminder will be due 24h before start; confirm again closer to the day.");
  if ((input.priceBdt ?? 0) > 0 && !(input.advanceBdt ?? 0)) w.push("Priced booking with no advance — no-show risk.");
  return w;
}
export function rescheduleBooking(s: Ops2State, id: string, newStartAt: number, now = Date.now()): { state: Ops2State; booking?: Booking; warnings?: string[] } & Err {
  const b = s.bookings.find((x) => x.id === id);
  if (!b) return fail(s, "not_found", "Booking not found.");
  if (b.status !== "proposed" && b.status !== "confirmed") return fail(s, "not_active", `Booking is ${b.status}.`);
  if (!(newStartAt > now)) return fail(s, "start_in_past", "New start must be in the future.");
  const clash = s.bookings.find((x) => x.id !== id && x.resourceId === b.resourceId && x.status === "confirmed" && overlaps(x, newStartAt, b.durationMin));
  if (clash) return fail(s, "slot_taken", `Confirmed booking ${clash.id} overlaps the new slot.`);
  const next: Booking = { ...b, startAt: newStartAt, reminderSentAt: undefined,
    reminderDueAt: b.status === "confirmed" ? Math.max(now, newStartAt - DAY_MS) : b.reminderDueAt,
    history: [...(b.history ?? []), { at: now, kind: "reschedule", text: `Rescheduled to ${new Date(newStartAt).toISOString()}` }] };
  return { state: { ...s, bookings: s.bookings.map((x) => x.id === id ? next : x) }, booking: next, warnings: bookingWarnings({ startAt: newStartAt, advanceBdt: b.advanceBdt, priceBdt: b.priceBdt }, now) };
}
export function markNoShow(s: Ops2State, id: string, now = Date.now()): { state: Ops2State; booking?: Booking } & Err {
  const b = s.bookings.find((x) => x.id === id);
  if (!b) return fail(s, "not_found", "Booking not found.");
  if (b.status !== "confirmed") return fail(s, "not_confirmed", "Only confirmed bookings can be no-show.");
  if (now < b.startAt) return fail(s, "not_started", "Booking has not started yet — cannot mark no-show.");
  const next: Booking = { ...b, status: "no-show", history: [...(b.history ?? []), { at: now, kind: "no-show", text: "Customer did not show." }] };
  return { state: { ...s, bookings: s.bookings.map((x) => x.id === id ? next : x) }, booking: next };
}
export const searchBookings = (s: Ops2State, q: string, status?: Booking["status"]) => {
  const needle = q.trim().toLowerCase();
  return s.bookings.filter((b) => (!status || b.status === status)
    && (!needle || `${b.customer} ${b.phone} ${b.service} ${b.code ?? ""} ${b.id}`.toLowerCase().includes(needle)));
};
export function bookingsCsv(s: Ops2State, status?: Booking["status"]): string {
  const rows = searchBookings(s, "", status).sort((a,b)=>a.startAt-b.startAt)
    .map((b) => [b.code ?? b.id, b.serial ?? "", b.customer, phoneCsvCell(b.phone), b.service, new Date(b.startAt).toISOString(), b.status, b.priceBdt ?? "", b.advanceBdt, b.advanceTxnId ?? "", b.note ?? ""]);
  return [["code","serial","customer","phone","service","start_at","status","price_bdt","advance_bdt","advance_txn_id","note"].join(","),
    ...rows.map((r) => r.map((c,i) => i === 3 ? c : csvEscape(c)).join(","))].join("\n") + "\n";
}
export const bookingPrintData = (b: Booking) => ({ page: { size: "A4", widthMm: 210, heightMm: 297 },
  code: b.code ?? b.id, serial: b.serial ?? null, customer: b.customer, phone: b.phone, service: b.service,
  startAt: new Date(b.startAt).toISOString(), durationMin: b.durationMin, status: b.status,
  priceBdt: b.priceBdt ?? null, advanceBdt: b.advanceBdt, advancePaidBdt: b.advancePaidBdt,
  advanceTxnId: b.advanceTxnId ?? null, note: b.note ?? null });
