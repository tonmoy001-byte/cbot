import { adjustStock, answer, bdt, findDelivery, findProduct, quote, recordUnknown, renderSavedReply, suggestSavedReply, type Brain, type UnknownRecord } from "./catalog";
import { categoryProducts, detailsLine, normalizeWelcome, orderPagePath, parsePayload, productCard, productCards, receiptCard, resolveWelcome, defaultWelcome, shortProductLine, type Outbound, type WelcomeConfig } from "./sequence";

export type Mode = "ai" | "human";
export type ConvStatus = "needs-you" | "open" | "done";
export type Message = { id: string; from: "customer" | "cbot" | "human" | "system"; text: string; at: number; meta?: string; outbound?: Outbound };
export type Conversation = {
  id: string; customer: string; channel: string;
  mode: Mode; status: ConvStatus; unread: number; messages: Message[];
  pendingIds: string[]; batchDueAt: number | null; autoRevertAt: number | null; handoverReason?: string;
  unknownCount?: number; welcomeSentAt?: number | null;
};
export type Order = {
  id: string; conversationId: string; customer: string; phone: string; address: string;
  productName: string; qty: number; subtotal: number; delivery: number | null; discount: number; total: number;
  zone: string; status: "pending" | "confirmed" | "shipped" | "delivered" | "cancelled"; at: number;
  productId?: string; variant?: string | null; statusPath?: string; deliveryChargeLater?: boolean;
};
export type LedgerLine = { id: string; type: "ai-reply" | "saved-reply" | "clarify" | "failed-ai" | "handover" | "photo-match" | "voice-note" | "media-failed" | "topup" | "welcome-sequence" | "auto-suggest"; credits: number; balanceAfter: number; note: string; at: number };
export type FeedItem = { id: string; kind: "notification" | "activity"; text: string; at: number };
export type EngineState = {
  conversations: Conversation[]; orders: Order[]; ledger: LedgerLine[]; feed: FeedItem[];
  credits: number; assistantStopped: boolean; trialDaysLeft: number;
  // Phase 5 billing (optional for state saved by earlier phases)
  topups?: import("./billing").TopupOrder[];
  lowBalanceThreshold?: number; lowBalanceAlerted?: boolean;
  trialEndsAt?: number | null; hasPaidTopup?: boolean; addonInterest?: string[];
  welcome?: WelcomeConfig;
  unknowns?: UnknownRecord[]; autoSuggest?: boolean;
  teach?: import("./teach").TeachState;
  whatsappSub?: { status: "active" | "expired"; startedAt: number; expiresAt: number; months: number; pricePerMonthBdt: number; source?: string; reminderQueuedFor?: number } | null;
};
export const BATCH_MS = 4_000; // was 15s: felt like no-reply; still merges rapid multi-line messages
export const AI_REPLY_CREDIT = 1;
let seq = 1000;
const id = (p: string) => `${p}${++seq}`;
const feed = (s: EngineState, kind: FeedItem["kind"], text: string, at: number) =>
  ({ ...s, feed: [{ id: id("f"), kind, text, at }, ...s.feed].slice(0, 60) });

/** Test fixture only — never used as runtime/app data. */
export function fixtureEngine(now = Date.now()): EngineState {
  return {
    credits: 50, welcome: defaultWelcome, unknowns: [], autoSuggest: true, assistantStopped: false, trialDaysLeft: 7, topups: [], lowBalanceThreshold: 20, lowBalanceAlerted: false, trialEndsAt: now + 7 * 86400_000, hasPaidTopup: false, addonInterest: [],
    conversations: [
      { id: "c1", customer: "Rahim (demo customer)", channel: "Messenger", mode: "ai", status: "open", unread: 1,
        messages: [{ id: "m1", from: "customer", text: "Assalamu alaikum, earbuds dam koto?", at: now - 60_000 }],
        pendingIds: [], batchDueAt: null, autoRevertAt: null, welcomeSentAt: now - 86400_000 },
      { id: "c2", customer: "Fatema (demo customer)", channel: "Messenger", mode: "human", status: "needs-you", unread: 0,
        messages: [
          { id: "m2", from: "customer", text: "iPhone price koto?", at: now - 3600_000 },
          { id: "m3", from: "system", text: "Handover: unknown product — human mode. Auto-revert scheduled.", at: now - 3590_000 },
        ],
        pendingIds: [], batchDueAt: null, autoRevertAt: now + 30 * 60_000, handoverReason: "unknown product", welcomeSentAt: now - 86400_000 },
      { id: "c3", customer: "Karim (demo customer)", channel: "Messenger", mode: "ai", status: "done", unread: 0,
        messages: [
          { id: "m4", from: "customer", text: "delivery time koto?", at: now - 7200_000 },
          { id: "m5", from: "cbot", text: "Saved reply (free): Dhaka delivery usually 1–2 working days, outside Dhaka 2–4 working days. Demo policy.", at: now - 7190_000, meta: "saved-reply · credit 0" },
        ],
        pendingIds: [], batchDueAt: null, autoRevertAt: null, welcomeSentAt: now - 86400_000 },
    ],
    orders: [], ledger: [],
    feed: [{ id: "f0", kind: "activity", text: "Phase 2 simulated inbox ready. No real Messenger connected.", at: now }],
  };
}


/** Runtime default: empty inbox, zero credits until DB account loads. */
export function emptyEngine(now = Date.now()): EngineState {
  return { credits: 0, welcome: defaultWelcome, unknowns: [], autoSuggest: true, assistantStopped: false,
    trialDaysLeft: 0, topups: [], lowBalanceThreshold: 20, lowBalanceAlerted: false, trialEndsAt: now,
    hasPaidTopup: false, addonInterest: [], conversations: [], orders: [], ledger: [], feed: [] };
}

const patchConv = (s: EngineState, convId: string, fn: (c: Conversation) => Conversation): EngineState =>
  ({ ...s, conversations: s.conversations.map((c) => (c.id === convId ? fn(c) : c)) });

/** Customer message arrives: queued into 15s batch, timer resets on each new message. */
export function receiveMessage(s: EngineState, convId: string, text: string, now = Date.now()): EngineState {
  const mid = id("m");
  let next = patchConv(s, convId, (c) => ({
    ...c, status: c.status === "done" ? "open" : c.status, unread: c.unread + 1,
    messages: [...c.messages, { id: mid, from: "customer", text, at: now }],
    pendingIds: [...c.pendingIds, mid], batchDueAt: now + BATCH_MS,
  }));
  next = feed(next, "activity", `Message received, batching 15s: “${text.slice(0, 60)}”`, now);
  return next;
}


export const outboundText = (o: Outbound): string =>
  o.kind === "text" || o.kind === "quick-replies" ? o.text
  : o.kind === "media" ? (o.caption ?? `[${o.media}]`)
  : o.cards.map((c) => `${c.title} — ${c.subtitle}`).join("\n");
const outboundMessage = (o: Outbound, at: number): Message =>
  ({ id: id("m"), from: "cbot", text: outboundText(o), at, outbound: o, meta: `${o.source} · credit 0${o.delayMs ? ` · delay ${o.delayMs}ms` : ""}` });

/** First-message welcome, once per customer. Free; returns state unchanged if already sent/off. */
export function maybeWelcome(s: EngineState, brain: Brain, convId: string, now = Date.now(), origin?: string): EngineState {
  const conv = s.conversations.find((c) => c.id === convId);
  const config = normalizeWelcome(s.welcome ?? defaultWelcome);
  if (!conv || conv.welcomeSentAt || !config.enabled || s.assistantStopped) return s;
  const steps = resolveWelcome(config, brain, origin);
  if (!steps.length) return s;
  let next = patchConv(s, convId, (c) => ({ ...c, welcomeSentAt: now, messages: [...c.messages, ...steps.map((o) => outboundMessage(o, now))] }));
  next = { ...next, ledger: [{ id: id("l"), type: "welcome-sequence" as const, credits: 0, balanceAfter: next.credits, note: `Welcome sequence ${steps.length} step(s), free, first message only`, at: now }, ...next.ledger] };
  return feed(next, "activity", `Welcome sequence sent free (${steps.length} steps, first message).`, now);
}

/** Card/quick-reply tap (Messenger postback or simulator). Free, grounded, no invented facts. */
export function applyPayload(s: EngineState, brain: Brain, convId: string, rawPayload: string, now = Date.now(), origin?: string): EngineState {
  const parsed = parsePayload(rawPayload);
  const conv = s.conversations.find((c) => c.id === convId);
  if (!parsed || !conv || s.assistantStopped || conv.mode === "human") return s;
  let outs: Outbound[] = [];
  if (parsed.action === "category") {
    const products = categoryProducts(brain, parsed.value);
    outs = products.length
      ? [{ kind: "text", text: `${parsed.value} category:`, free: true, source: "category" },
         { kind: "cards", cards: productCards(products, origin), free: true, source: "category" }]
      : [{ kind: "text", text: `${parsed.value} category te ekhon product nai.`, free: true, source: "category" }];
  } else {
    const product = brain.products.find((x) => x.id === parsed.value);
    if (!product) return s;
    if (parsed.action === "details") {
      outs = [{ kind: "text", text: detailsLine(product), free: true, source: "card-details" },
              { kind: "cards", cards: [productCard(product, origin)], free: true, source: "card-details" }];
    } else if (product.stock <= 0) {
      outs = [{ kind: "text", text: shortProductLine(product, "banglish"), free: true, source: "card-order" }];
    } else {
      const link = origin ? new URL(orderPagePath(product.id), origin).toString() : orderPagePath(product.id);
      outs = [{ kind: "text", text: `${shortProductLine(product, "banglish")}\nOrder page: ${link}\nBa ekhane name, phone, address din.`, free: true, source: "card-order" },
              { kind: "cards", cards: [productCard(product, origin)], free: true, source: "card-order" }];
    }
  }
  return patchConv(s, convId, (c) => ({ ...c, status: "open", messages: [...c.messages, ...outs.map((o) => outboundMessage(o, now))] }));
}
export function newCustomerConversation(s: EngineState, name = "New customer"): { state: EngineState; id: string } {
  const convId = id("c-new-");
  return { id: convId, state: { ...s, conversations: [{ id: convId, customer: name, channel: "Messenger", mode: "ai", status: "open", unread: 0, messages: [], pendingIds: [], batchDueAt: null, autoRevertAt: null, welcomeSentAt: null }, ...s.conversations] } };
}

/** Flush one conversation batch: saved reply free, AI charged once, failed/stopped/human = no AI charge. */
export function flushBatch(s: EngineState, brain: Brain, convId: string, now = Date.now(), opts: { failAi?: boolean; origin?: string } = {}): EngineState {
  const conv = s.conversations.find((c) => c.id === convId);
  if (!conv || conv.pendingIds.length === 0) return s;
  const pending = conv.messages.filter((m) => conv.pendingIds.includes(m.id));
  const joined = pending.map((m) => m.text).join(" ");
  const clear = (x: EngineState, extra: Partial<Conversation> = {}) =>
    patchConv(x, convId, (c) => ({ ...c, pendingIds: [], batchDueAt: null, ...extra }));

  if (s.assistantStopped) {
    let next = clear(s, { status: "needs-you" });
    next = patchConv(next, convId, (c) => ({ ...c, messages: [...c.messages, { id: id("m"), from: "system", text: "Assistant stopped (trial/credit state). No reply sent, no credit charged.", at: now }] }));
    return feed(next, "notification", "Assistant stopped: message waiting, no reply, no charge.", now);
  }
  // Legacy bug: simple no-match used to lock human mode and silence later
  // product questions. Those handovers (and expired timers) resume AI here.
  const legacyUnknownHandover = conv.mode === "human" && /no-match|unknown-product/.test(conv.handoverReason ?? "");
  const timerExpired = conv.mode === "human" && conv.autoRevertAt !== null && now >= conv.autoRevertAt;
  const effectiveMode = legacyUnknownHandover || timerExpired ? "ai" : conv.mode;
  if (effectiveMode === "human") {
    const next = clear(s, { status: "needs-you" });
    return feed(next, "notification", `${conv.customer} wrote during human mode — AI stayed silent, no charge.`, now);
  }
  const welcomed = maybeWelcome(s, brain, convId, now, opts.origin);
  const welcomeSent = welcomed !== s;
  if (welcomeSent) s = welcomed;
  let r = answer(joined, brain);
  // Pure greeting on first message: welcome sequence already greeted; don't repeat.
  if (welcomeSent && r.facts.includes("saved:greeting")) {
    return clear(s, { mode: "ai", status: "open", unknownCount: 0 });
  }
  const unknownCount = r.source === "clarify" ? (conv.unknownCount ?? 0) + 1 : 0;
  if (r.source === "clarify" && unknownCount >= 2) {
    r = { text: "Dui bar bujhte parini, tai human agent er kache handover korchi. Human ekhanei reply diben.", source: "handover", lang: r.lang, mockCredit: 1, facts: ["repeated-unknown"] };
  }
  if (opts.failAi && r.source !== "saved-reply" && r.source !== "clarify") {
    let next = clear(s, { status: "needs-you" });
    next = { ...next, ledger: [{ id: id("l"), type: "failed-ai", credits: 0, balanceAfter: next.credits, note: "AI job failed — not charged", at: now }, ...next.ledger] };
    next = patchConv(next, convId, (c) => ({ ...c, messages: [...c.messages, { id: id("m"), from: "system", text: "AI job failed. No credit charged. Human notified.", at: now }] }));
    return feed(next, "notification", "AI job failed, 0 credit charged.", now);
  }
  const charge = r.source === "saved-reply" || r.source === "clarify" ? 0 : AI_REPLY_CREDIT;
  if (charge > 0 && s.credits < charge) {
    let next = clear(s, { status: "needs-you" });
    next = patchConv(next, convId, (c) => ({ ...c, messages: [...c.messages, { id: id("m"), from: "system", text: "No credits left. Assistant cannot reply. No charge.", at: now }] }));
    return feed(next, "notification", "Out of credits: no reply, no charge.", now);
  }
  let next: EngineState = { ...s, credits: s.credits - charge };
  next = { ...next, ledger: [{ id: id("l"), type: r.source === "saved-reply" ? "saved-reply" : r.source === "clarify" ? "clarify" : r.source === "handover" ? "handover" : "ai-reply", credits: charge, balanceAfter: next.credits, note: `${pending.length} message(s) batched → 1 reply (${r.source})`, at: now }, ...next.ledger] };
  const isHandover = r.source === "handover";
  next = clear(next, isHandover
    ? { mode: "human", status: "needs-you", autoRevertAt: now + 30 * 60_000, handoverReason: r.facts.join(", "), unknownCount: 0 }
    : { mode: "ai", status: "open", autoRevertAt: null, handoverReason: undefined, unknownCount });
  next = patchConv(next, convId, (c) => ({ ...c, messages: [...c.messages, { id: id("m"), from: "cbot", text: r.text, at: now, meta: `${r.source} · ${r.lang} · credit ${charge} · AI disclosed` }] }));
  if (r.source === "clarify") {
    const withUnknown = recordUnknown({ ...brain, unknowns: next.unknowns ?? brain.unknowns ?? [] }, joined, now);
    next = { ...next, unknowns: withUnknown.unknowns };
    brain.unknowns = withUnknown.unknowns;
  }
  const savedProductIds = r.facts.filter((f) => f.startsWith("saved-product:")).map((f) => f.slice(14));
  if (savedProductIds.length) {
    const cards = savedProductIds.flatMap((pid) => brain.products.filter((x) => x.id === pid)).map((x) => productCard(x, opts.origin));
    if (cards.length) next = patchConv(next, convId, (c) => ({ ...c, messages: [...c.messages, outboundMessage({ kind: "cards", cards, free: true, source: "saved-reply-products" }, now)] }));
  }
  const matched = findProduct(joined, brain);
  if (matched && r.source === "mock-ai") {
    const cardOut: Outbound = { kind: "cards", cards: [productCard(matched, opts.origin)], free: true, source: "product-card" };
    next = patchConv(next, convId, (c) => ({ ...c, messages: [...c.messages, outboundMessage(cardOut, now)] }));
  } else if (r.source === "clarify" && !welcomeSent) {
    const qr: Outbound = { kind: "quick-replies", text: "Category theke choose korun:", replies: brain.categories.slice(0, 13).map((c) => ({ title: c, payload: `CBOT_CATEGORY:${c}` })), free: true, source: "category-buttons" };
    next = patchConv(next, convId, (c) => ({ ...c, messages: [...c.messages, outboundMessage(qr, now)] }));
  }
  next = feed(next, "activity", `Reply sent (${r.source}), credit ${charge}, balance ${next.credits}.`, now);
  if (isHandover) next = feed(next, "notification", `Handover to human: ${conv.customer} (${r.facts.join(", ")}). Auto-revert in 30 min.`, now);
  return next;
}

/** Send a saved reply (any mode): variables rendered, limits enforced, product cards attached, free ledger line. */
export function sendSavedReply(s: EngineState, brain: Brain, convId: string, replyId: string,
  vars: Record<string, string> = {}, now = Date.now(), origin?: string): { state: EngineState; error?: string } {
  const reply = brain.savedReplies.find((r) => r.id === replyId || r.shortcut === replyId.replace(/^\//, ""));
  if (!reply) return { state: s, error: "Saved reply not found." };
  if ((reply.productIds?.length ?? 0) > 10) return { state: s, error: "max 10 products per reply" };
  if (1 + (reply.messages?.length ?? 0) > 5) return { state: s, error: "max 5 messages per reply" };
  const conv = s.conversations.find((c) => c.id === convId);
  const rendered = renderSavedReply(reply, { customer: conv?.customer ?? "", name: conv?.customer ?? "", ...vars });
  if (!rendered.ok) return { state: s, error: rendered.error };
  let next = patchConv(s, convId, (c) => ({ ...c, unread: 0, messages: [...c.messages,
    ...rendered.messages.map((text) => ({ id: id("m"), from: "human" as const, text, at: now, meta: `saved-reply /${reply.shortcut ?? reply.trigger} · credit 0` }))] }));
  const cards = (reply.productIds ?? []).flatMap((pid) => brain.products.filter((x) => x.id === pid)).map((x) => productCard(x, origin));
  if (cards.length) next = patchConv(next, convId, (c) => ({ ...c, messages: [...c.messages, outboundMessage({ kind: "cards", cards, free: true, source: "saved-reply-products" }, now)] }));
  next = { ...next, ledger: [{ id: id("l"), type: "saved-reply" as const, credits: 0, balanceAfter: next.credits, note: `Saved reply sent: ${reply.name ?? reply.trigger} (${reply.scope ?? "shared"})`, at: now }, ...next.ledger] };
  return { state: feed(next, "activity", `Saved reply sent free: ${reply.name ?? reply.trigger}.`, now) };
}
/** Deterministic auto-suggest chip action: toggle-gated, 0-credit ledger line, sends the saved reply. */
export function applyAutoSuggest(s: EngineState, brain: Brain, convId: string, now = Date.now(), origin?: string): { state: EngineState; error?: string; chip?: string } {
  if (s.autoSuggest === false || brain.autoSuggest === false) return { state: s, error: "Auto-suggest is off." };
  const conv = s.conversations.find((c) => c.id === convId);
  const lastCustomer = [...(conv?.messages ?? [])].reverse().find((m) => m.from === "customer");
  const suggestion = lastCustomer ? suggestSavedReply(lastCustomer.text, brain) : null;
  if (!suggestion) return { state: s, error: "No saved-reply suggestion for the last customer message." };
  const sent = sendSavedReply(s, brain, convId, suggestion.reply.id, {}, now, origin);
  if (sent.error) return sent;
  const next = { ...sent.state, ledger: [{ id: id("l"), type: "auto-suggest" as const, credits: 0, balanceAfter: sent.state.credits,
    note: `Auto-suggest deterministic: ${suggestion.chip} (score ${suggestion.score})`, at: now }, ...sent.state.ledger] };
  return { state: next, chip: suggestion.chip };
}
export function humanReply(s: EngineState, convId: string, text: string, now = Date.now()): EngineState {
  const next = patchConv(s, convId, (c) => ({ ...c, unread: 0, messages: [...c.messages, { id: id("m"), from: "human", text, at: now }] }));
  return feed(next, "activity", "Human reply sent.", now);
}
export function setMode(s: EngineState, convId: string, mode: Mode, now = Date.now(), revertMinutes = 30): EngineState {
  const next = patchConv(s, convId, (c) => ({ ...c, mode, status: mode === "human" ? "needs-you" : "open", autoRevertAt: mode === "human" ? now + revertMinutes * 60_000 : null, handoverReason: mode === "human" ? "manual takeover" : undefined }));
  return feed(next, "activity", mode === "human" ? `Human takeover, auto-revert in ${revertMinutes} min.` : "Back to AI mode.", now);
}
export function autoRevert(s: EngineState, now = Date.now()): EngineState {
  let changed = false;
  const conversations = s.conversations.map((c) => {
    if (c.mode === "human" && c.autoRevertAt !== null && now >= c.autoRevertAt) {
      changed = true;
      return { ...c, mode: "ai" as Mode, status: "open" as ConvStatus, autoRevertAt: null, messages: [...c.messages, { id: id("m"), from: "system" as const, text: "Auto-revert: human timer ended, AI mode resumed.", at: now }] };
    }
    return c;
  });
  if (!changed) return s;
  return feed({ ...s, conversations }, "activity", "Auto-revert: conversation returned to AI mode.", now);
}
export function markDone(s: EngineState, convId: string): EngineState {
  return patchConv(s, convId, (c) => ({ ...c, status: "done", unread: 0, pendingIds: [], batchDueAt: null }));
}
export function markRead(s: EngineState, convId: string): EngineState {
  return patchConv(s, convId, (c) => ({ ...c, unread: 0 }));
}

export type OrderInput = { conversationId: string; productId: string; qty: number; zone?: string; discountReq: number; name: string; phone: string; address: string; variant?: string; offerCode?: string; origin?: string };
export function createOrder(s: EngineState, brain: Brain, input: OrderInput, now = Date.now()): { state: EngineState; error?: string; order?: Order } {
  const product = brain.products.find((p) => p.id === input.productId) ?? findProduct(input.productId, brain);
  if (!product) return { state: s, error: "Product not in catalog — order not created." };
  if (product.stock < input.qty) return { state: s, error: `Stock ${product.stock} only — order not created, stock not invented.` };
  if (!/^01[3-9]\d{8}$/.test(input.phone.replace(/[\s-]/g, ""))) return { state: s, error: "Valid BD mobile needed (01XXXXXXXXX)." };
  if (!input.name.trim() || !input.address.trim()) return { state: s, error: "Name and address needed." };
  const rule = input.zone ? findDelivery(input.zone, brain) : null; // unset zone: order arrives, charge later
  // Operator discount (discountReq from dashboard) is capped; a public offer code also works.
  const q = quote(product, input.qty, rule, input.discountReq, brain, input.offerCode ? { offerCode: input.offerCode } : { internal: true });
  const stockError = adjustStock(brain, [{ productId: product.id, variant: input.variant, qty: input.qty }], -1);
  if (stockError) return { state: s, error: stockError };
  const order: Order = {
    id: id("ORD-"), conversationId: input.conversationId, customer: input.name, phone: input.phone, address: input.address,
    productName: product.name, qty: input.qty, subtotal: q.subtotal, delivery: q.delivery, discount: q.discount,
    total: q.subtotal + (q.delivery ?? 0) - q.discount, zone: rule?.zone ?? "Unset — charge later", status: "pending", at: now,
    productId: product.id, variant: input.variant ?? null, deliveryChargeLater: !rule,
  };
  order.statusPath = `/order/status/${order.id}`;
  let next: EngineState = { ...s, orders: [order, ...s.orders] };
  next = patchConv(next, input.conversationId, (c) => ({ ...c, messages: [...c.messages, { id: id("m"), from: "cbot", text: `Order received (COD): ${order.id} — ${product.name} × ${input.qty}, subtotal ${bdt(q.subtotal)}, delivery ${q.delivery === null ? "zone unset — charge later" : q.delivery === 0 ? "free" : bdt(q.delivery)}, discount ${bdt(q.discount)} (cap ${bdt(q.cap)}), total ${bdt(order.total)}. Human will confirm.`, at: now, meta: "order receipt" }] }));
  const receipt: Outbound = { kind: "cards", cards: [receiptCard(order, order.statusPath, input.origin)], free: true, source: "receipt-card" };
  next = patchConv(next, input.conversationId, (c) => ({ ...c, messages: [...c.messages, outboundMessage(receipt, now)] }));
  next = feed(next, "notification", `New order ${order.id}: ${bdt(order.total)} COD.`, now);
  return { state: next, order };
}
export function setOrderStatus(s: EngineState, orderId: string, status: Order["status"], now = Date.now(), brain?: Brain): EngineState {
  const prev = s.orders.find((o) => o.id === orderId);
  if (brain && prev && status === "cancelled" && prev.status !== "cancelled" && prev.productId)
    adjustStock(brain, [{ productId: prev.productId, variant: prev.variant, qty: prev.qty }], 1); // restore stock
  const next = { ...s, orders: s.orders.map((o) => (o.id === orderId ? { ...o, status } : o)) };
  return feed(next, "activity", `Order ${orderId} → ${status}.`, now);
}
