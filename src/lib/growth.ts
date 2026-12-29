// Phase 6 growth: follow-ups, broadcasts, leads/bookings, courier/SMS, analytics.
// Credential-gated, fail-closed. Demo sends are labelled; nothing real is sent.
export const WINDOW_MS = 23 * 3600_000; // 23h safety inside Meta 24h window
let seq = 5000;
const id = (p: string) => `${p}${++seq}`;

export type CustomerProfile = {
  id: string; name: string; phone?: string; lastCustomerAt: number;
  optedOut: boolean; tags: string[]; totalOrders: number; totalSpentBdt: number;
};
export type FollowupKind = "abandoned" | "unpaid" | "post-delivery" | "review";
export const SEQUENCES: Record<FollowupKind, { label: string; steps: { afterMs: number; text: string }[] }> = {
  abandoned: { label: "Abandoned chat", steps: [
    { afterMs: 2 * 3600_000, text: "Hi! You were asking about a product earlier — want me to help you finish? (AI assistant, reply STOP to opt out)" },
    { afterMs: 20 * 3600_000, text: "Still interested? Stock can change, so I can check the latest price/stock for you. (AI assistant, STOP to opt out)" }] },
  unpaid: { label: "Unpaid order", steps: [
    { afterMs: 3 * 3600_000, text: "Your order is waiting for confirmation/payment. Want to confirm it? (AI assistant, STOP to opt out)" },
    { afterMs: 21 * 3600_000, text: "Last reminder today: shall we keep your order reserved or cancel it? (AI assistant, STOP to opt out)" }] },
  "post-delivery": { label: "Post-delivery check", steps: [
    { afterMs: 4 * 3600_000, text: "Your parcel was delivered — is everything okay with the product? (AI assistant, STOP to opt out)" }] },
  review: { label: "Review request", steps: [
    { afterMs: 8 * 3600_000, text: "Thanks for shopping with us! A short review would really help. How was your experience? (AI assistant, STOP to opt out)" }] },
};
export type Enrollment = {
  id: string; customerId: string; kind: FollowupKind; refId?: string;
  status: "active" | "stopped" | "completed" | "blocked-window";
  stepIndex: number; nextDueAt: number; createdAt: number; stopReason?: string;
  sentLog: { at: number; text: string; demo: true }[];
};
export type Segment = "recent-23h" | "buyers" | "leads" | "all-opted-in";
export type BroadcastCard = { title: string; subtitle?: string; buttons: { label: string; payload: string }[] };
export type Broadcast = {
  id: string; title: string; message: string; segment: Segment;
  scheduledAt: number; status: "scheduled" | "sent-demo" | "blocked";
  recipientIds: string[]; excluded: number; createdAt: number; note?: string;
  testSentAt?: number; testRecipient?: string; offer?: string; offerExpiresAt?: number;
  cards?: BroadcastCard[]; audienceTags?: string[];
};
export type Lead = { id: string; name: string; phone: string; interest: string; status: "new" | "contacted" | "qualified" | "won" | "lost"; source: string; at: number; starred?: boolean; pageId?: string; snoozedUntil?: number };
export const LEAD_STATUS_LABELS = { new:"New", contacted:"Follow-up", qualified:"Qualified", won:"Won", lost:"Lost" } as const;
export type Booking = { id: string; customer: string; phone: string; service: string; date: string; time: string; status: "pending" | "confirmed" | "cancelled" | "no-show"; note?: string; at: number; priceBdt?: number; serial?: number; code?: string; advanceTxnId?: string };
export type Shipment = { id: string; orderId: string; courier: "steadfast" | "pathao" | "manual"; trackingCode: string; status: "created" | "picked" | "in-transit" | "delivered" | "returned"; customerId?: string; updatedAt: number };
export type GrowthState = {
  customers: CustomerProfile[]; enrollments: Enrollment[]; broadcasts: Broadcast[];
  leads: Lead[]; bookings: Booking[]; shipments: Shipment[]; log: string[];
  followupsEnabled?: boolean; broadcastsEnabled?: boolean; leadPages?: { pageId: string; enabled: boolean }[];
};
export function normalizeGrowth(s: GrowthState): GrowthState {
  return { ...s, followupsEnabled: s.followupsEnabled ?? true, broadcastsEnabled: s.broadcastsEnabled ?? true, leadPages: s.leadPages ?? [] };
}
export const setGrowthSwitch = (s: GrowthState, key: "followupsEnabled" | "broadcastsEnabled", enabled: boolean): GrowthState =>
  log({ ...normalizeGrowth(s), [key]: enabled }, `${key === "followupsEnabled" ? "Follow-ups" : "Broadcasts"} switch ${enabled ? "ON" : "OFF"} (demo).`);
export function setLeadPageSwitchGrowth(s: GrowthState, pageId: string, enabled: boolean): GrowthState {
  const base = normalizeGrowth(s);
  return log({ ...base, leadPages: [...(base.leadPages ?? []).filter((x)=>x.pageId!==pageId), { pageId, enabled }] },
    `Lead capture for page ${pageId} ${enabled ? "ON" : "OFF (default)"} (demo).`);
}

export function fixtureGrowth(now = Date.now()): GrowthState {
  return {
    customers: [
      { id: "cu1", name: "Rahim (demo)", phone: "01700000001", lastCustomerAt: now - 1 * 3600_000, optedOut: false, tags: ["lead"], totalOrders: 0, totalSpentBdt: 0 },
      { id: "cu2", name: "Fatema (demo)", phone: "01700000002", lastCustomerAt: now - 5 * 3600_000, optedOut: false, tags: ["buyer"], totalOrders: 2, totalSpentBdt: 2960 },
      { id: "cu3", name: "Karim (demo)", lastCustomerAt: now - 30 * 3600_000, optedOut: false, tags: ["buyer"], totalOrders: 1, totalSpentBdt: 1510 },
      { id: "cu4", name: "Nusrat (demo)", lastCustomerAt: now - 2 * 3600_000, optedOut: true, tags: [], totalOrders: 0, totalSpentBdt: 0 },
    ],
    enrollments: [], broadcasts: [],
    leads: [{ id: "LD-1", name: "Rahim (demo)", phone: "01700000001", interest: "Wireless earbuds", status: "new", source: "Messenger (simulated)", at: now - 3600_000 }],
    bookings: [{ id: "BK-1", customer: "Fatema (demo)", phone: "01700000002", service: "Product demo call", date: new Date(now + 86400_000).toISOString().slice(0, 10), time: "11:00", status: "pending", at: now }],
    shipments: [{ id: "SH-1", orderId: "ORD-DEMO-1", courier: "manual", trackingCode: "MANUAL-DEMO-1", status: "in-transit", customerId: "cu2", updatedAt: now - 3600_000 }],
    log: ["Phase 6 growth ready (demo). No real message, courier or SMS is connected."],
  };
}

export const inWindow = (c: CustomerProfile, now: number) => !c.optedOut && now - c.lastCustomerAt <= WINDOW_MS;
const log = (s: GrowthState, text: string): GrowthState => ({ ...s, log: [text, ...s.log].slice(0, 60) });

export function enroll(s: GrowthState, customerId: string, kind: FollowupKind, now = Date.now(), refId?: string): { state: GrowthState; enrollment?: Enrollment; error?: string } {
  if (s.followupsEnabled === false) return { state: s, error: "Follow-ups switch is OFF — not enrolled." };
  const c = s.customers.find((x) => x.id === customerId);
  if (!c) return { state: s, error: "Customer not found." };
  if (c.optedOut) return { state: s, error: "Customer opted out — follow-up not enrolled." };
  if (s.enrollments.some((e) => e.customerId === customerId && e.kind === kind && e.status === "active"))
    return { state: s, error: "Already enrolled in this sequence." };
  const e: Enrollment = { id: id("FU-"), customerId, kind, refId, status: "active", stepIndex: 0, nextDueAt: now + SEQUENCES[kind].steps[0].afterMs, createdAt: now, sentLog: [] };
  return { state: log({ ...s, enrollments: [e, ...s.enrollments] }, `Enrolled ${c.name} in ${SEQUENCES[kind].label} (demo).`), enrollment: e };
}

export function stopEnrollments(s: GrowthState, customerId: string, reason: string, kinds?: FollowupKind[]): GrowthState {
  let changed = false;
  const enrollments = s.enrollments.map((e) => {
    if (e.customerId === customerId && e.status === "active" && (!kinds || kinds.includes(e.kind))) {
      changed = true; return { ...e, status: "stopped" as const, stopReason: reason };
    } return e;
  });
  return changed ? log({ ...s, enrollments }, `Follow-ups stopped for ${customerId}: ${reason}.`) : s;
}

/** Customer replied or ordered: sequences that would nag them stop. */
export const onCustomerReply = (s: GrowthState, customerId: string, now = Date.now()) =>
  stopEnrollments({ ...s, customers: s.customers.map((c) => c.id === customerId ? { ...c, lastCustomerAt: now } : c) }, customerId, "customer replied");
export const onOrderPlaced = (s: GrowthState, customerId: string) =>
  stopEnrollments(s, customerId, "order placed", ["abandoned", "unpaid"]);

const OPT_OUT = /^\s*(stop|unsubscribe|opt[\s-]?out|বন্ধ|থামুন)\s*[.!]?\s*$/i;
export const isOptOut = (text: string) => OPT_OUT.test(text);
export function applyOptOut(s: GrowthState, customerId: string): GrowthState {
  const next = { ...s, customers: s.customers.map((c) => c.id === customerId ? { ...c, optedOut: true } : c) };
  return log(stopEnrollments(next, customerId, "opted out"), `${customerId} opted out — all follow-ups/broadcasts excluded.`);
}

/** Scheduler tick: send due steps (demo-labelled) only inside 23h window + not opted out. */
export function runDueFollowups(s: GrowthState, now = Date.now()): { state: GrowthState; sent: number; blocked: number } {
  if (s.followupsEnabled === false) return { state: s, sent: 0, blocked: 0 };
  let sent = 0, blocked = 0;
  const enrollments = s.enrollments.map((e) => {
    if (e.status !== "active" || now < e.nextDueAt) return e;
    const c = s.customers.find((x) => x.id === e.customerId);
    if (!c || c.optedOut) { blocked++; return { ...e, status: "stopped" as const, stopReason: "opted out" }; }
    if (now - c.lastCustomerAt > WINDOW_MS) { blocked++; return { ...e, status: "blocked-window" as const, stopReason: "outside 23h window — no cold outreach" }; }
    const step = SEQUENCES[e.kind].steps[e.stepIndex];
    sent++;
    const nextIndex = e.stepIndex + 1;
    const done = nextIndex >= SEQUENCES[e.kind].steps.length;
    return { ...e, stepIndex: nextIndex, status: done ? "completed" as const : "active" as const,
      nextDueAt: done ? e.nextDueAt : e.createdAt + SEQUENCES[e.kind].steps[nextIndex].afterMs,
      sentLog: [...e.sentLog, { at: now, text: step.text, demo: true as const }] };
  });
  const state = sent || blocked ? log({ ...s, enrollments }, `Scheduler tick (demo): ${sent} follow-up(s) sent-demo, ${blocked} blocked. No real message sent.`) : s;
  return { state, sent, blocked };
}

export function segmentRecipients(s: GrowthState, segment: Segment, now = Date.now(), audienceTags?: string[]): { recipients: CustomerProfile[]; excluded: number } {
  const pool = s.customers.filter((c) =>
    (segment === "buyers" ? c.totalOrders > 0 :
    segment === "leads" ? c.tags.includes("lead") : true)
    && (!audienceTags?.length || audienceTags.some((t)=>c.tags.includes(t))));
  const recipients = pool.filter((c) => inWindow(c, now));
  return { recipients, excluded: pool.length - recipients.length };
}

export function createBroadcast(s: GrowthState, input: { title: string; message: string; segment: Segment; scheduledAt: number; offer?: string; offerExpiresAt?: number; cards?: BroadcastCard[]; audienceTags?: string[] }, now = Date.now()): { state: GrowthState; broadcast?: Broadcast; error?: string } {
  if (s.broadcastsEnabled === false) return { state: s, error: "Broadcast switch is OFF — not scheduled." };
  if (!input.title.trim() || !input.message.trim()) return { state: s, error: "Title and message needed." };
  for (const c of input.cards ?? []) if (!c.title.trim() || !c.buttons?.length || c.buttons.length > 3)
    return { state: s, error: "Each broadcast card needs a title and 1–3 buttons." };
  const { recipients, excluded } = segmentRecipients(s, input.segment, Math.max(now, input.scheduledAt), input.audienceTags);
  if (recipients.length === 0)
    return { state: s, error: "No recipients inside the 23h window — broadcast blocked. No cold outreach." };
  const b: Broadcast = { id: id("BC-"), title: input.title, message: input.message, segment: input.segment,
    scheduledAt: input.scheduledAt, status: "scheduled", recipientIds: recipients.map((r) => r.id),
    excluded, createdAt: now, offer: input.offer, offerExpiresAt: input.offerExpiresAt, cards: input.cards, audienceTags: input.audienceTags,
    note: "23h window only; test-send required before it can send-demo." };
  return { state: log({ ...s, broadcasts: [b, ...s.broadcasts] }, `Broadcast scheduled (demo): ${recipients.length} in-window, ${excluded} excluded.`), broadcast: b };
}

export function runDueBroadcasts(s: GrowthState, now = Date.now()): { state: GrowthState; sent: number } {
  let sent = 0;
  const broadcasts = s.broadcasts.map((b) => {
    if (b.status !== "scheduled" || now < b.scheduledAt) return b;
    if (s.broadcastsEnabled === false || !b.testSentAt) { sent++; return { ...b, status: "blocked" as const,
      note: s.broadcastsEnabled === false ? "Broadcast switch OFF — blocked, nothing sent." : "Test-send gate: send a test first — blocked, nothing sent." }; }
    const stillIn = b.recipientIds.filter((cid) => { const c = s.customers.find((x) => x.id === cid); return c && inWindow(c, now); });
    sent++;
    return { ...b, status: stillIn.length ? "sent-demo" as const : "blocked" as const, recipientIds: stillIn,
      excluded: b.excluded + (b.recipientIds.length - stillIn.length),
      note: stillIn.length ? `Sent-demo to ${stillIn.length} in-window customer(s). No real message sent.` : "All recipients left the 23h window — blocked, nothing sent." };
  });
  return { state: sent ? log({ ...s, broadcasts }, `Broadcast tick (demo): ${sent} processed. No real message sent.`) : s, sent };
}

export function addLead(s: GrowthState, input: { name: string; phone: string; interest: string; pageId?: string }, now = Date.now()): { state: GrowthState; error?: string; duplicateWarning?: string } {
  if (input.pageId && !(s.leadPages ?? []).some((x)=>x.pageId===input.pageId && x.enabled))
    return { state: s, error: `Lead capture for page ${input.pageId} is OFF (default) — enable it first.` };
  if (!input.name.trim() || !/^01[3-9]\d{8}$/.test(input.phone.replace(/[\s-]/g, ""))) return { state: s, error: "Name + valid BD mobile needed." };
  const dupe = s.leads.find((l)=>l.phone.replace(/[\s-]/g,"")===input.phone.replace(/[\s-]/g,"") && !["won","lost"].includes(l.status));
  if (dupe) return { state: s, error: `Duplicate warning: open lead ${dupe.id} already has this phone.`, duplicateWarning: dupe.id };
  const lead: Lead = { id: id("LD-"), name: input.name, phone: input.phone, interest: input.interest || "General", status: "new", source: input.pageId ? `Page ${input.pageId} (demo)` : "Manual (demo)", at: now, pageId: input.pageId, starred: false };
  return { state: log({ ...s, leads: [lead, ...s.leads] }, `Lead added (demo): ${lead.name}.`) };
}
export const setLeadStatus = (s: GrowthState, leadId: string, status: Lead["status"]) =>
  ({ ...s, leads: s.leads.map((l) => l.id === leadId ? { ...l, status } : l) });

export function addBooking(s: GrowthState, input: { customer: string; phone: string; service: string; date: string; time: string; priceBdt?: number; note?: string }, now = Date.now()): { state: GrowthState; error?: string; warnings?: string[] } {
  if (!input.customer.trim() || !input.service.trim() || !input.date || !input.time) return { state: s, error: "Customer, service, date and time needed." };
  if (!/^01[3-9]\d{8}$/.test(input.phone.replace(/[\s-]/g, ""))) return { state: s, error: "Valid BD mobile needed." };
  const startAt = new Date(`${input.date}T${input.time}:00`).getTime();
  const warnings: string[] = [];
  if (Number.isFinite(startAt) && startAt <= now) warnings.push("Booking date/time is in the past.");
  if (Number.isFinite(startAt) && startAt - now > 24 * 3600_000) warnings.push("More than 24h away — reconfirm closer to the day.");
  const serial = s.bookings.filter((x)=>x.date===input.date).length + 1;
  const b: Booking = { id: id("BK-"), ...input, status: "pending", at: now, serial,
    code: `BK-${input.date.replace(/-/g,"")}-${String(serial).padStart(3,"0")}` };
  return { state: log({ ...s, bookings: [b, ...s.bookings] }, `Booking pending (demo) ${b.code}: ${b.service} ${b.date} ${b.time}. Human confirms — never auto-confirmed.`), warnings };
}
export const setBookingStatus = (s: GrowthState, bookingId: string, status: Booking["status"]) =>
  ({ ...s, bookings: s.bookings.map((b) => b.id === bookingId ? { ...b, status } : b) });

// --- Courier + SMS adapters, env-gated fail-closed ---
export type EnvLike = Record<string, string | undefined>;
export function courierHealth(env: EnvLike = process.env) {
  return {
    steadfast: env.STEADFAST_API_KEY && env.STEADFAST_SECRET_KEY ? "configured" : "not_connected",
    pathao: env.PATHAO_CLIENT_ID && env.PATHAO_CLIENT_SECRET && env.PATHAO_ACCESS_TOKEN && env.PATHAO_STORE_ID ? "configured" : "not_connected",
    sms: env.SMS_API_KEY && env.SMS_SENDER_ID ? "configured" : "not_connected",
  } as const;
}
type FetchLike = (url: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
export async function createConsignment(
  courier: "steadfast" | "pathao", order: { orderId: string; name: string; phone: string; address: string; codBdt: number },
  env: EnvLike = process.env, fetchFn: FetchLike = fetch as unknown as FetchLike,
): Promise<{ ok: boolean; status: string; trackingCode?: string; error?: string }> {
  if (courierHealth(env)[courier] !== "configured")
    return { ok: false, status: "not_configured", error: `${courier} not connected — owner API credentials needed. No consignment created.` };
  try {
    const url = courier === "steadfast" ? "https://portal.steadfast.com.bd/api/v1/create_order" : "https://api-hermes.pathao.com/aladdin/api/v1/orders";
    const res = await fetchFn(url, { method: "POST", headers: { "Content-Type": "application/json",
      ...(courier === "steadfast" ? { "Api-Key": env.STEADFAST_API_KEY!, "Secret-Key": env.STEADFAST_SECRET_KEY! }
        : { Authorization: `Bearer ${env.PATHAO_ACCESS_TOKEN}` }) },
      body: JSON.stringify(courier === "steadfast"
        ? { invoice: order.orderId, recipient_name: order.name, recipient_phone: order.phone, recipient_address: order.address, cod_amount: order.codBdt }
        : { store_id: Number(env.PATHAO_STORE_ID) || env.PATHAO_STORE_ID, merchant_order_id: order.orderId, recipient_name: order.name, recipient_phone: order.phone, recipient_address: order.address, amount_to_collect: order.codBdt, item_type: 2, delivery_type: 48 }) });
    if (!res.ok) return { ok: false, status: "provider_error", error: `${courier} HTTP ${res.status} — no consignment confirmed.` };
    const data = (await res.json()) as Record<string, unknown>;
    const consignment = data.consignment as Record<string, unknown> | undefined;
    const tracking = String(consignment?.tracking_code ?? data.tracking_code ?? "");
    if (!tracking) return { ok: false, status: "provider_error", error: "Provider returned no tracking code — not confirmed." };
    return { ok: true, status: "created", trackingCode: tracking };
  } catch { return { ok: false, status: "provider_error", error: "Courier request failed — no consignment confirmed." }; }
}
export async function sendSms(phone: string, text: string, env: EnvLike = process.env, fetchFn: FetchLike = fetch as unknown as FetchLike) {
  if (courierHealth(env).sms !== "configured")
    return { ok: false, status: "not_configured", error: "SMS not connected — owner SMS API key + sender ID needed. Nothing sent." };
  try {
    const res = await fetchFn(env.SMS_API_URL || "https://api.sms.example.invalid/send", { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.SMS_API_KEY}` },
      body: JSON.stringify({ sender_id: env.SMS_SENDER_ID, phone, text }) });
    return res.ok ? { ok: true, status: "sent" } : { ok: false, status: "provider_error", error: `SMS HTTP ${res.status} — not confirmed sent.` };
  } catch { return { ok: false, status: "provider_error", error: "SMS request failed — not confirmed sent." }; }
}

/** Manual tracking update; delivered triggers post-delivery + review enrollments. */
export function updateShipment(s: GrowthState, shipmentId: string, status: Shipment["status"], now = Date.now()): GrowthState {
  const sh = s.shipments.find((x) => x.id === shipmentId);
  if (!sh) return s;
  let next: GrowthState = { ...s, shipments: s.shipments.map((x) => x.id === shipmentId ? { ...x, status, updatedAt: now } : x) };
  next = log(next, `Shipment ${sh.trackingCode} → ${status} (manual/demo tracking).`);
  if (status === "delivered" && sh.customerId) {
    next = enroll(next, sh.customerId, "post-delivery", now, sh.orderId).state;
    next = enroll(next, sh.customerId, "review", now, sh.orderId).state;
  }
  return next;
}
export function addManualShipment(s: GrowthState, orderId: string, trackingCode: string, customerId?: string, now = Date.now()): GrowthState {
  const sh: Shipment = { id: id("SH-"), orderId, courier: "manual", trackingCode: trackingCode || `MANUAL-${orderId}`, status: "created", customerId, updatedAt: now };
  return log({ ...s, shipments: [sh, ...s.shipments] }, `Manual shipment added (demo): ${sh.trackingCode}.`);
}

// --- Analytics from demo data, labelled ---
export type AnalyticsInput = {
  conversations: number; customerMessages: number; aiReplies: number; savedReplies: number;
  handovers: number; orders: { total: number; status: string }[]; creditsSpent: number; creditsBalance: number;
  leads: number; bookings: number;
};
export function computeAnalytics(a: AnalyticsInput) {
  const delivered = a.orders.filter((o) => o.status === "delivered");
  const revenue = a.orders.filter((o) => o.status !== "cancelled").reduce((sum, o) => sum + o.total, 0);
  const pct = (n: number, d: number) => d === 0 ? 0 : Math.round((n / d) * 1000) / 10;
  return {
    conversations: a.conversations, customerMessages: a.customerMessages,
    aiReplies: a.aiReplies, savedReplies: a.savedReplies, handovers: a.handovers,
    handoverRatePct: pct(a.handovers, a.conversations),
    orders: a.orders.length, delivered: delivered.length,
    conversionPct: pct(a.orders.length, a.conversations),
    revenueBdt: revenue,
    avgOrderBdt: a.orders.length ? Math.round(revenue / a.orders.length) : 0,
    creditsSpent: a.creditsSpent, creditsBalance: a.creditsBalance,
    costPerOrderCredits: a.orders.length ? Math.round((a.creditsSpent / a.orders.length) * 10) / 10 : 0,
    leads: a.leads, bookings: a.bookings,
  };
}
export const DEMO_ANALYTICS: AnalyticsInput = {
  conversations: 42, customerMessages: 118, aiReplies: 61, savedReplies: 19, handovers: 6,
  orders: [
    { total: 1510, status: "delivered" }, { total: 1450, status: "delivered" },
    { total: 2960, status: "shipped" }, { total: 910, status: "pending" }, { total: 450, status: "cancelled" },
  ],
  creditsSpent: 68, creditsBalance: 50, leads: 9, bookings: 3,
};

export function testBroadcast(s: GrowthState, broadcastId: string, testRecipient: string, now = Date.now()): { state: GrowthState; error?: string } {
  const b = s.broadcasts.find((x) => x.id === broadcastId);
  if (!b) return { state: s, error: "Broadcast not found." };
  if (!testRecipient.trim()) return { state: s, error: "Test recipient needed — send the test to yourself first." };
  if (/\{\{[^}]+\}\}/.test(b.message)) return { state: s, error: "Message still has {{placeholders}}." };
  const next = { ...s, broadcasts: s.broadcasts.map((x) => x.id === broadcastId ? { ...x, testSentAt: now, testRecipient } : x) };
  return { state: log(next, `Broadcast test sent-demo to ${testRecipient} (demo, no real message). Gate open for "${b.title}".`) };
}
export function broadcastOfferContext(s: GrowthState, now = Date.now()): string | null {
  if (s.broadcastsEnabled === false) return null;
  const b = s.broadcasts.find((x) => x.offer && x.testSentAt && (!x.offerExpiresAt || now < x.offerExpiresAt));
  return b ? `Active broadcast offer (${b.title}): ${b.offer}. Mention only if relevant; do not invent extra discount.` : null;
}
export const toggleLeadStarGrowth = (s: GrowthState, leadId: string): GrowthState =>
  ({ ...s, leads: s.leads.map((l) => l.id === leadId ? { ...l, starred: !l.starred } : l) });
export function searchLeadsGrowth(s: GrowthState, q: string, opts: { starredOnly?: boolean; status?: Lead["status"] } = {}) {
  const needle = q.trim().toLowerCase();
  return s.leads.filter((l) => (!needle || `${l.name} ${l.phone} ${l.interest}`.toLowerCase().includes(needle))
    && (!opts.starredOnly || l.starred) && (!opts.status || l.status === opts.status));
}
export function leadStatsGrowth(s: GrowthState, now = Date.now()) {
  return { total: s.leads.length, starred: s.leads.filter((l)=>l.starred).length,
    untouched: s.leads.filter((l)=>l.status==="new" && now-l.at>=86400_000).length,
    byStatus: Object.fromEntries(Object.keys(LEAD_STATUS_LABELS).map((k)=>[k, s.leads.filter((l)=>l.status===k).length])) };
}
