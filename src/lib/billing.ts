import type { EngineState, FeedItem, LedgerLine } from "./conversation";
import { createBanglaQrIntent, type PaymentLink } from "./paylinks";

/**
 * Phase 5 — money code, credential-gated, fail-closed.
 * 1 credit = ৳1. Packs ৳200–৳10,000. Real payment needs owner merchant
 * credentials in server env (bKash Tokenized Checkout: BKASH_*), secure
 * entry only, never chat. User has a bKash merchant account but no API
 * credentials yet, so bKash returns not_configured and fetch is never
 * called. Manual / Bangla QR intents stay pending until an owner/admin
 * confirms with a reference + exact amount. Credit grant is idempotent:
 * a duplicate callback/confirm never grants twice. No fake paid state.
 */

export const CREDIT_PACKS = [1000, 2000, 5000, 10000] as const;
export const MIN_TOPUP_BDT = 1000;
export const MAX_TOPUP_BDT = 100000;
export const QR_TTL_MS = 60_000; // unified QR intent life (billing + paylinks)
export const TOPUP_TERMS = "Credits are prepaid, 1 credit = ৳1, minimum top-up ৳1,000. Credit grants only after verified payment or owner confirmation; a screenshot/QR scan alone is not payment.";
export const WHATSAPP_MONTHLY_BDT = 1000;
export const DEFAULT_LOW_BALANCE = 20;
export const TOPUP_TTL_MS = 30 * 60_000;
export const ADDONS = [
  { id: "shop", label: "Shop website domain", priceBdt: 1000, period: "month" },
  { id: "whatsapp", label: "WhatsApp official API number", priceBdt: 1000, period: "month" },
] as const;

export type PaymentMethod = "bkash" | "manual-qr" | "nagad" | "card" | "bank";
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod,string> = { bkash:"bKash", "manual-qr":"Bangla QR / manual", nagad:"Nagad (not connected)", card:"Card (not connected)", bank:"Bank transfer (not connected)" };
export type TopupStatus = "pending" | "paid" | "failed" | "expired";
export type TopupOrder = {
  id: string; credits: number; amountBdt: number; method: PaymentMethod;
  status: TopupStatus; createdAt: number; expiresAt: number;
  providerRef?: string; paymentId?: string; paidAt?: number; note?: string;
  termsAcceptedAt?: number; repeatOf?: string;
};
export type EmailQueueItem = { id:string; kind:string; to?:string; subject:string; body:string; at:number; status:"queued"; detail:string };
export type OwnerNotifyItem = { id:string; kind:string; text:string; refId?:string; at:number; status:"queued"; delivered:false };
export type WhatsappSubscription = { status:"active"|"expired"; startedAt:number; expiresAt:number; months:number; pricePerMonthBdt:number; source?:string; reminderQueuedFor?:number };
export type AttributedLedgerLine = LedgerLine & { source?:string; channel?:string; conversationId?:string; customerId?:string; refId?:string; method?:string };

let seq = 5000;
const id = (p: string) => `${p}${++seq}`;
const feed = (s: EngineState, kind: FeedItem["kind"], text: string, at: number): EngineState =>
  ({ ...s, feed: [{ id: id("f"), kind, text, at }, ...s.feed].slice(0, 60) });

export type NormalizedEngine = EngineState & {
  topups: TopupOrder[]; lowBalanceThreshold: number; lowBalanceAlerted: boolean;
  trialEndsAt: number | null; hasPaidTopup: boolean; addonInterest: string[];
  emailQueue: EmailQueueItem[]; ownerNotifyQueue: OwnerNotifyItem[];
  whatsappSub: WhatsappSubscription | null; activatedPaylinks: string[];
};
/** Fill Phase 5 fields for state saved by earlier phases. */
export function normalizeEngine(s: EngineState): NormalizedEngine {
  return {
    ...s,
    topups: s.topups ?? [],
    lowBalanceThreshold: s.lowBalanceThreshold ?? DEFAULT_LOW_BALANCE,
    lowBalanceAlerted: s.lowBalanceAlerted ?? false,
    trialEndsAt: s.trialEndsAt ?? null,
    hasPaidTopup: s.hasPaidTopup ?? false,
    addonInterest: s.addonInterest ?? [],
    emailQueue: (s as Partial<NormalizedEngine>).emailQueue ?? [],
    ownerNotifyQueue: (s as Partial<NormalizedEngine>).ownerNotifyQueue ?? [],
    whatsappSub: (s as Partial<NormalizedEngine>).whatsappSub ?? null,
    activatedPaylinks: (s as Partial<NormalizedEngine>).activatedPaylinks ?? [],
  };
}

export const isLowBalance = (s: EngineState) =>
  s.credits <= (s.lowBalanceThreshold ?? DEFAULT_LOW_BALANCE);

/** Add one low-balance notification when crossing the threshold. */
export function checkLowBalance(sIn: EngineState, now = Date.now()): EngineState {
  const s = normalizeEngine(sIn);
  if (isLowBalance(s) && !s.lowBalanceAlerted) {
    const queued: NormalizedEngine = { ...s, lowBalanceAlerted: true, emailQueue: [{ id: id("em"), kind: "low-balance", subject: "cbot low balance", body: `Balance ${s.credits} credits (alert at ${s.lowBalanceThreshold}). Top up (min ৳${MIN_TOPUP_BDT}) to keep the assistant running.`, at: now, status: "queued", detail: "Queued only — SMTP not connected, no email sent." }, ...s.emailQueue] };
    return feed(queued, "notification",
      `Low balance: ${s.credits} credits left (alert at ${s.lowBalanceThreshold}). Top up to keep the assistant running.`, now);
  }
  if (!isLowBalance(s) && s.lowBalanceAlerted) return { ...s, lowBalanceAlerted: false };
  return s;
}

export function validatePack(amountBdt: number): string | null {
  if (!Number.isInteger(amountBdt)) return "Top-up amount must be a whole taka amount.";
  if (amountBdt < MIN_TOPUP_BDT || amountBdt > MAX_TOPUP_BDT)
    return `Top-up must be between ৳${MIN_TOPUP_BDT} and ৳${MAX_TOPUP_BDT}.`;
  return null;
}

/** Create a pending top-up intent. Never grants credit by itself. */
export function createTopup(
  sIn: EngineState, amountBdt: number, method: PaymentMethod, now = Date.now(),
  opts: { termsAccepted?: boolean; repeatOf?: string } = {},
): { state: EngineState; topup?: TopupOrder; error?: string } {
  const s = normalizeEngine(sIn);
  if (!opts.termsAccepted) return { state: s, error: `Terms gate: accept the top-up terms first. ${TOPUP_TERMS}` };
  const err = validatePack(amountBdt);
  if (err) return { state: s, error: err };
  const topup: TopupOrder = {
    id: id("TOP-"), credits: amountBdt, amountBdt, method,
    status: "pending", createdAt: now, expiresAt: now + TOPUP_TTL_MS, termsAcceptedAt: now, repeatOf: opts.repeatOf,
  };
  const next = feed({ ...s, topups: [topup, ...s.topups] }, "activity",
    `Top-up intent ${topup.id}: ৳${amountBdt} = ${amountBdt} credits via ${PAYMENT_METHOD_LABELS[method]} — pending, no credit granted yet.`, now);
  return { state: next, topup };
}

export type ConfirmResult = {
  state: EngineState; granted: boolean; duplicate?: boolean; error?: string;
};

/**
 * Confirm a top-up as paid (verified bKash callback or owner manual
 * confirm). Idempotent: already-paid returns duplicate with no second
 * grant. Amount mismatch / expired / failed never grant.
 */
export function confirmTopup(
  sIn: EngineState, topupId: string,
  proof: { amountBdt: number; providerRef: string },
  now = Date.now(),
): ConfirmResult {
  const s = normalizeEngine(sIn);
  const topup = s.topups.find((t) => t.id === topupId);
  if (!topup) return { state: s, granted: false, error: "Top-up not found." };
  if (topup.status === "paid")
    return { state: s, granted: false, duplicate: true, error: "Already paid — duplicate callback ignored, credit granted once." };
  if (topup.status === "failed")
    return { state: s, granted: false, error: "Top-up already failed — create a new top-up." };
  if (topup.status === "expired" || now > topup.expiresAt) {
    const next = { ...s, topups: s.topups.map((t) => t.id === topupId ? { ...t, status: "expired" as TopupStatus } : t) };
    return { state: feed(next, "notification", `Top-up ${topupId} expired — no credit granted.`, now), granted: false, error: "Top-up expired — no credit granted." };
  }
  if (!proof.providerRef?.trim())
    return { state: s, granted: false, error: "Payment reference required — not confirmed." };
  if (proof.amountBdt !== topup.amountBdt)
    return { state: feed(s, "notification", `Top-up ${topupId} amount mismatch: expected ৳${topup.amountBdt}, got ৳${proof.amountBdt} — rejected, no credit granted.`, now),
      granted: false, error: `Amount mismatch: expected ৳${topup.amountBdt}, got ৳${proof.amountBdt}. Rejected.` };

  const credits = s.credits + topup.credits;
  const line: AttributedLedgerLine = {
    id: id("l"), type: "topup", credits: topup.credits, balanceAfter: credits,
    source: "topup", channel: topup.method, refId: topup.id, method: topup.method,
    note: `Top-up ${topup.id} paid via ${topup.method} (ref ${proof.providerRef}) — +${topup.credits} credits`,
    at: now,
  };
  let next: EngineState = {
    ...s, credits, hasPaidTopup: true, lowBalanceAlerted: false,
    assistantStopped: false,
    topups: s.topups.map((t) => t.id === topupId
      ? { ...t, status: "paid" as TopupStatus, providerRef: proof.providerRef, paidAt: now } : t),
    ledger: [line, ...s.ledger],
  };
  next = feed(next, "notification",
    `Top-up paid: +${topup.credits} credits, balance ${credits}. Assistant ${s.assistantStopped ? "reactivated" : "running"}.`, now);
  return { state: checkLowBalance(next, now), granted: true };
}

export function failTopup(sIn: EngineState, topupId: string, reason = "payment failed", now = Date.now()): EngineState {
  const s = normalizeEngine(sIn);
  const topup = s.topups.find((t) => t.id === topupId);
  if (!topup || topup.status !== "pending") return s;
  const next = { ...s, topups: s.topups.map((t) => t.id === topupId ? { ...t, status: "failed" as TopupStatus, note: reason } : t) };
  return feed(next, "notification", `Top-up ${topupId} failed (${reason}) — no credit granted.`, now);
}

/** Expire stale pending top-ups. Paid top-ups never expire. */
export function expireTopups(sIn: EngineState, now = Date.now()): EngineState {
  const s = normalizeEngine(sIn);
  if (!s.topups.some((t) => t.status === "pending" && now > t.expiresAt)) return s;
  return { ...s, topups: s.topups.map((t) =>
    t.status === "pending" && now > t.expiresAt ? { ...t, status: "expired" as TopupStatus } : t) };
}

/** Trial expiry stops the assistant even with balance, until a paid top-up. */
export function expireTrial(sIn: EngineState, now = Date.now()): EngineState {
  const s = normalizeEngine(sIn);
  if (s.hasPaidTopup || s.assistantStopped) return s;
  const ended = (s.trialEndsAt !== null && now >= s.trialEndsAt) || s.trialDaysLeft <= 0;
  if (!ended) return s;
  return feed({ ...s, assistantStopped: true, trialDaysLeft: 0 }, "notification",
    "Trial ended — assistant stopped even though credits remain. A paid top-up reactivates it.", now);
}

export function setLowBalanceThreshold(sIn: EngineState, threshold: number, now = Date.now()): EngineState {
  const s = normalizeEngine(sIn);
  const t = Math.max(0, Math.min(10000, Math.floor(threshold) || 0));
  return checkLowBalance({ ...s, lowBalanceThreshold: t, lowBalanceAlerted: false }, now);
}

export function toggleAddonInterest(sIn: EngineState, addonId: string): EngineState {
  const s = normalizeEngine(sIn);
  const has = s.addonInterest.includes(addonId);
  return { ...s, addonInterest: has ? s.addonInterest.filter((a) => a !== addonId) : [...s.addonInterest, addonId] };
}

const csvCell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
/** Usage CSV export from ledger lines, oldest first. */
export function statementForRange(ledger: LedgerLine[], fromAt: number, toAt: number) {
  const lines = [...ledger].filter((l) => l.at >= fromAt && l.at <= toAt).sort((a,b)=>a.at-b.at) as AttributedLedgerLine[];
  const delta = (l: LedgerLine) => l.type === "topup" ? l.credits : -l.credits;
  return { fromAt, toAt, lines, count: lines.length,
    credited: lines.filter((l)=>delta(l)>0).reduce((a,l)=>a+delta(l),0),
    debited: lines.filter((l)=>delta(l)<0).reduce((a,l)=>a-delta(l),0),
    net: lines.reduce((a,l)=>a+delta(l),0),
    openingBalance: lines.length ? lines[0].balanceAfter - delta(lines[0]) : null,
    closingBalance: lines.length ? lines[lines.length-1].balanceAfter : null,
    bySource: Object.fromEntries([...new Set(lines.map((l)=>l.source ?? l.type))].map((k)=>[k, lines.filter((l)=>(l.source ?? l.type)===k).reduce((a,l)=>a+delta(l),0)])) };
}
export const STATEMENT_RANGES = ["today","7d","30d","all"] as const;
export function statementRangeBounds(range: typeof STATEMENT_RANGES[number], now = Date.now()) {
  if (range === "all") return { fromAt: 0, toAt: now };
  if (range === "today") { const d = new Date(now); d.setHours(0,0,0,0); return { fromAt: d.getTime(), toAt: now }; }
  return { fromAt: now - (range === "7d" ? 7 : 30) * 86400_000, toAt: now };
}
export function usageCsv(ledger: LedgerLine[], range?: { fromAt: number; toAt: number }): string {
  const src = range ? statementForRange(ledger, range.fromAt, range.toAt).lines : [...ledger].sort((a,b)=>a.at-b.at) as AttributedLedgerLine[];
  const rows = src.map((l) =>
    [new Date(l.at).toISOString(), l.type, l.type === "topup" ? l.credits : -l.credits, l.balanceAfter, l.note, l.source ?? "", l.channel ?? "", l.refId ?? "", l.conversationId ?? "", l.customerId ?? ""]
      .map(csvCell).join(","));
  return ["date,type,credits_delta,balance_after,note,source,channel,ref_id,conversation_id,customer_id", ...rows].join("\n") + "\n";
}

export function invoiceFor(topup: TopupOrder) {
  return {
    invoiceId: `INV-${topup.id.replace(/^TOP-/, "")}`,
    topupId: topup.id, status: topup.status, method: topup.method,
    credits: topup.credits, amountBdt: topup.amountBdt,
    providerRef: topup.providerRef ?? null,
    createdAt: new Date(topup.createdAt).toISOString(),
    paidAt: topup.paidAt ? new Date(topup.paidAt).toISOString() : null,
    note: topup.status === "paid"
      ? "Receipt for prepaid cbot credits. 1 credit = ৳1."
      : "Not paid yet — this is not a payment receipt.",
  };
}

/* ---------------- Payment adapters (credential-gated) ---------------- */

export type PaymentConfig = {
  bkashUsername?: string; bkashPassword?: string;
  bkashAppKey?: string; bkashAppSecret?: string;
  bkashBaseUrl: string; bkashCallbackUrl?: string;
  banglaQrPayeeName?: string; banglaQrPayeeAccount?: string; banglaQrAcquirerGui?: string;
  nagadConfigured: boolean; cardConfigured: boolean; bankConfigured: boolean;
  webhookSecret?: string;
};
export function getPaymentConfig(env: Record<string, string | undefined> = process.env): PaymentConfig {
  return {
    bkashUsername: env.BKASH_MERCHANT_USERNAME || undefined,
    bkashPassword: env.BKASH_MERCHANT_PASSWORD || undefined,
    bkashAppKey: env.BKASH_APP_KEY || undefined,
    bkashAppSecret: env.BKASH_APP_SECRET || undefined,
    bkashBaseUrl: (env.BKASH_BASE_URL || "https://tokenized.sandbox.bka.sh/v1.2.0-beta").replace(/\/$/, ""),
    bkashCallbackUrl: env.BKASH_CALLBACK_URL || undefined,
    banglaQrPayeeName: env.BANGLA_QR_PAYEE_NAME || undefined,
    banglaQrPayeeAccount: env.BANGLA_QR_PAYEE_ACCOUNT || undefined,
    banglaQrAcquirerGui: env.BANGLA_QR_ACQUIRER_GUI || undefined,
    nagadConfigured: Boolean(env.NAGAD_MERCHANT_ID && env.NAGAD_API_KEY),
    cardConfigured: Boolean(env.CARD_GATEWAY_KEY && env.CARD_GATEWAY_SECRET),
    bankConfigured: Boolean(env.BANK_ACCOUNT_NAME && env.BANK_ACCOUNT_NUMBER),
    webhookSecret: env.PAYMENT_WEBHOOK_SECRET || undefined,
  };
}
export const bkashConfigured = (c: PaymentConfig) =>
  Boolean(c.bkashUsername && c.bkashPassword && c.bkashAppKey && c.bkashAppSecret && c.bkashCallbackUrl);
export const paymentHealth = (c: PaymentConfig) => ({
  bkash: bkashConfigured(c) ? "keys-present-unverified" : "not_connected",
  bkashUsernameSet: Boolean(c.bkashUsername), bkashPasswordSet: Boolean(c.bkashPassword),
  bkashAppKeySet: Boolean(c.bkashAppKey), bkashAppSecretSet: Boolean(c.bkashAppSecret),
  bkashCallbackUrlSet: Boolean(c.bkashCallbackUrl),
  banglaQr: c.banglaQrPayeeName && c.banglaQrPayeeAccount && c.banglaQrAcquirerGui ? "payee-configured" : "not_connected",
  nagad: "not_connected_stub", card: "not_connected_stub", bank: "not_connected_stub",
  qrTtlSeconds: QR_TTL_MS / 1000, minTopupBdt: MIN_TOPUP_BDT,
  webhookSecretSet: Boolean(c.webhookSecret),
  packsBdt: [...CREDIT_PACKS], creditRate: "1 credit = ৳1",
  note: bkashConfigured(c)
    ? "bKash keys present in env; live health verified only after a real sandbox/live payment by the owner."
    : "Not connected. Owner has a bKash merchant account but no API credentials yet — bKash top-ups fail closed as not_configured, no fake paid state. Manual/Bangla QR intents need owner confirm with reference + exact amount.",
});

export type PaymentError = "not_configured" | "provider_error" | "invalid_input" | "amount_mismatch" | "not_paid";
export type CreatePaymentResult = {
  ok: boolean; error?: PaymentError; detail?: string;
  paymentId?: string; redirectUrl?: string; instructions?: string;
  qrPayload?: string; qrExpiresAt?: number; qrTtlSeconds?: number;
};
export type VerifyPaymentResult = {
  ok: boolean; error?: PaymentError; detail?: string;
  amountBdt?: number; providerRef?: string; merchantInvoiceNumber?: string;
};
export interface PaymentAdapter {
  createPayment(topup: TopupOrder): Promise<CreatePaymentResult>;
  verifyPayment(topup: TopupOrder, proof: { paymentId?: string }): Promise<VerifyPaymentResult>;
}

type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) =>
  Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Manual / Bangla QR: intent + instructions only, owner confirms later. */
export class ManualQrAdapter implements PaymentAdapter {
  constructor(private config: PaymentConfig) {}
  async createPayment(topup: TopupOrder): Promise<CreatePaymentResult> {
    if (!this.config.banglaQrPayeeName || !this.config.banglaQrPayeeAccount) {
      return { ok: false, error: "not_configured",
        detail: "Bangla QR payee not configured (BANGLA_QR_PAYEE_NAME / BANGLA_QR_PAYEE_ACCOUNT). Intent stays pending; no QR is shown and nothing is marked paid." };
    }
    const now = Date.now();
    const intent = createBanglaQrIntent(
      { id: topup.id, amountBdt: topup.amountBdt, status: "pending", expiresAt: topup.expiresAt, orderId: topup.id } as PaymentLink,
      this.config.banglaQrAcquirerGui ? { merchantName: this.config.banglaQrPayeeName, merchantAccount: this.config.banglaQrPayeeAccount, acquirerGui: this.config.banglaQrAcquirerGui } : null, now);
    return { ok: true, qrPayload: intent.payload, qrExpiresAt: intent.expiresAt ?? now + QR_TTL_MS, qrTtlSeconds: 60, instructions:
      `Pay ৳${topup.amountBdt} to ${this.config.banglaQrPayeeName} (${this.config.banglaQrPayeeAccount}) via Bangla QR / bKash / Nagad / bank, reference ${topup.id}. QR payload expires in 60 seconds — regenerate after that. Credits grant only after owner confirms reference + exact amount.${intent.ok ? "" : " QR payload not generated: acquirer GUI (BANGLA_QR_ACQUIRER_GUI) not configured — no fake QR shown."}` };
  }
  async verifyPayment(_topup?: TopupOrder, _proof?: { paymentId?: string }): Promise<VerifyPaymentResult> {
    return { ok: false, error: "not_paid", detail: "Manual payments are verified by owner confirm, not by callback." };
  }
}

/** bKash Tokenized Checkout adapter. Missing env = not_configured, no fetch. */
export class BkashAdapter implements PaymentAdapter {
  constructor(private config: PaymentConfig, private fetchFn: FetchFn = fetch as unknown as FetchFn) {}
  private async token(): Promise<string | null> {
    const r = await this.fetchFn(`${this.config.bkashBaseUrl}/tokenized/checkout/token/grant`, {
      method: "POST",
      headers: { "Content-Type": "application/json", username: this.config.bkashUsername!, password: this.config.bkashPassword! },
      body: JSON.stringify({ app_key: this.config.bkashAppKey, app_secret: this.config.bkashAppSecret }),
    });
    const j = (await r.json().catch(() => ({}))) as { id_token?: string };
    return r.ok && j.id_token ? j.id_token : null;
  }
  private headers(token: string) {
    return { "Content-Type": "application/json", Authorization: token, "X-APP-Key": this.config.bkashAppKey! };
  }
  async createPayment(topup: TopupOrder): Promise<CreatePaymentResult> {
    if (!bkashConfigured(this.config))
      return { ok: false, error: "not_configured", detail: "bKash API credentials not configured (BKASH_* env). No payment created, nothing marked paid." };
    try {
      const token = await this.token();
      if (!token) return { ok: false, error: "provider_error", detail: "bKash token grant failed." };
      const r = await this.fetchFn(`${this.config.bkashBaseUrl}/tokenized/checkout/create`, {
        method: "POST", headers: this.headers(token),
        body: JSON.stringify({
          mode: "0011", payerReference: topup.id, callbackURL: this.config.bkashCallbackUrl,
          amount: String(topup.amountBdt), currency: "BDT", intent: "sale",
          merchantInvoiceNumber: topup.id,
        }),
      });
      const j = (await r.json().catch(() => ({}))) as { paymentID?: string; bkashURL?: string; statusMessage?: string };
      if (!r.ok || !j.paymentID || !j.bkashURL)
        return { ok: false, error: "provider_error", detail: j.statusMessage || "bKash create payment failed." };
      return { ok: true, paymentId: j.paymentID, redirectUrl: j.bkashURL };
    } catch {
      return { ok: false, error: "provider_error", detail: "bKash request failed." };
    }
  }
  /** Execute then verify amount + invoice before any credit grant. */
  async verifyPayment(topup: TopupOrder, proof: { paymentId?: string }): Promise<VerifyPaymentResult> {
    if (!bkashConfigured(this.config))
      return { ok: false, error: "not_configured", detail: "bKash API credentials not configured — callback cannot be verified, no credit granted." };
    if (!proof.paymentId) return { ok: false, error: "invalid_input", detail: "paymentID required." };
    try {
      const token = await this.token();
      if (!token) return { ok: false, error: "provider_error", detail: "bKash token grant failed." };
      const r = await this.fetchFn(`${this.config.bkashBaseUrl}/tokenized/checkout/execute`, {
        method: "POST", headers: this.headers(token),
        body: JSON.stringify({ paymentID: proof.paymentId }),
      });
      const j = (await r.json().catch(() => ({}))) as {
        transactionStatus?: string; amount?: string; trxID?: string; merchantInvoiceNumber?: string; statusMessage?: string;
      };
      if (!r.ok || j.transactionStatus !== "Completed")
        return { ok: false, error: "not_paid", detail: j.statusMessage || `bKash status ${j.transactionStatus ?? "unknown"} — not paid.` };
      const amountBdt = Number(j.amount);
      if (j.merchantInvoiceNumber !== topup.id)
        return { ok: false, error: "amount_mismatch", detail: "merchantInvoiceNumber does not match this top-up — rejected." };
      if (amountBdt !== topup.amountBdt)
        return { ok: false, error: "amount_mismatch", detail: `Amount mismatch: expected ৳${topup.amountBdt}, got ৳${amountBdt}. Rejected.` };
      return { ok: true, amountBdt, providerRef: j.trxID || proof.paymentId, merchantInvoiceNumber: j.merchantInvoiceNumber };
    } catch {
      return { ok: false, error: "provider_error", detail: "bKash verify request failed." };
    }
  }
}

/** Nagad/card/bank: adapter stubs, gated. Even with env keys present they
 *  fail closed (no fetch, no fake paid) until a real provider integration
 *  is built and verified by the owner. */
export class GatedStubAdapter implements PaymentAdapter {
  constructor(private method: "nagad" | "card" | "bank", private keysPresent: boolean) {}
  private detail() { return `${PAYMENT_METHOD_LABELS[this.method]} adapter is a gated stub — ${this.keysPresent ? "keys present but provider integration not built/verified" : "provider credentials not configured"}. No payment created, nothing marked paid.`; }
  async createPayment(_topup?: TopupOrder): Promise<CreatePaymentResult> { return { ok: false, error: "not_configured", detail: this.detail() }; }
  async verifyPayment(_topup?: TopupOrder, _proof?: { paymentId?: string }): Promise<VerifyPaymentResult> { return { ok: false, error: "not_configured", detail: this.detail() }; }
}
export const paymentAdapters = (c: PaymentConfig): Record<PaymentMethod, PaymentAdapter> => ({
  bkash: new BkashAdapter(c),
  "manual-qr": new ManualQrAdapter(c),
  nagad: new GatedStubAdapter("nagad", c.nagadConfigured),
  card: new GatedStubAdapter("card", c.cardConfigured),
  bank: new GatedStubAdapter("bank", c.bankConfigured),
});

/* ------------- debit, top-up again, QR render data, WhatsApp ------------- */
/** Debit credits with attribution. Non-negative guard: insufficient
 *  balance debits nothing. Crossing low-balance queues an email (queued
 *  only, SMTP gated) + feed notification, once until reset by top-up. */
export function debitCredits(sIn: EngineState, amount: number,
  attr: { source?: string; channel?: string; conversationId?: string; customerId?: string; refId?: string; note?: string } = {},
  now = Date.now()): { state: EngineState; debited: boolean; error?: string; lowBalance?: boolean } {
  const s = normalizeEngine(sIn);
  if (!Number.isInteger(amount) || amount <= 0) return { state: s, debited: false, error: "Debit amount must be a positive whole number of credits." };
  if (s.credits < amount) return { state: checkLowBalance(s, now), debited: false, error: `Insufficient credits: balance ${s.credits}, debit ${amount} refused (balance never goes negative).`, lowBalance: true };
  const credits = s.credits - amount;
  const line: AttributedLedgerLine = { id: id("l"), type: "ai-reply", credits: amount, balanceAfter: credits,
    note: attr.note ?? `Debit ${amount} credits (${attr.source ?? "usage"})`, at: now,
    source: attr.source ?? "usage", channel: attr.channel, conversationId: attr.conversationId, customerId: attr.customerId, refId: attr.refId };
  const next = checkLowBalance({ ...s, credits, ledger: [line, ...s.ledger] }, now);
  return { state: next, debited: true, lowBalance: isLowBalance(next) };
}
/** "Top up again": new pending intent, same amount/method as a past top-up. */
export function repeatTopup(sIn: EngineState, topupId: string, now = Date.now(), opts: { termsAccepted?: boolean } = {}) {
  const s = normalizeEngine(sIn);
  const prev = s.topups.find((t) => t.id === topupId);
  if (!prev) return { state: s, error: "Top-up not found." };
  return createTopup(s, prev.amountBdt, prev.method, now, { termsAccepted: opts.termsAccepted, repeatOf: prev.id });
}
/** QR render data: payload text + 60s countdown. Deliberately NOT a fake
 *  QR matrix/image — render payload with a real QR library, or show the
 *  payload text for copy. Expired payloads must be regenerated. */
export function qrRenderData(payload: string, createdAt: number, now = Date.now()) {
  const expiresAt = createdAt + QR_TTL_MS;
  const secondsLeft = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return { payload, createdAt, expiresAt, ttlSeconds: 60, secondsLeft, expired: now >= expiresAt,
    render: "payload-text" as const, note: secondsLeft > 0 ? `QR payload valid ${secondsLeft}s — scan/copy now.` : "QR payload expired (60s) — regenerate before paying." };
}
export function quoteWhatsappSubscription(sIn: EngineState, months: number, now = Date.now(), mode: "extend" | "restart" = "extend") {
  const s = normalizeEngine(sIn);
  if (!Number.isInteger(months) || months < 1 || months > 12) return { error: "WhatsApp months must be a whole number 1–12." };
  const grossBdt = months * WHATSAPP_MONTHLY_BDT;
  const remainingMs = s.whatsappSub && s.whatsappSub.expiresAt > now ? s.whatsappSub.expiresAt - now : 0;
  const remainingCreditBdt = mode === "restart" ? Math.floor((remainingMs / (30 * 86400_000)) * WHATSAPP_MONTHLY_BDT) : 0;
  const base = mode === "extend" && remainingMs ? s.whatsappSub!.expiresAt : now;
  return { months, pricePerMonthBdt: WHATSAPP_MONTHLY_BDT, grossBdt, remainingCreditBdt,
    dueBdt: Math.max(0, grossBdt - remainingCreditBdt), prorated: remainingCreditBdt > 0,
    newExpiresAt: base + months * 30 * 86400_000, mode };
}
/** Activate/renew WhatsApp subscription. Call ONLY after verified payment
 *  (paylink confirm / owner confirm) — this function trusts its caller. */
export function activateWhatsapp(sIn: EngineState, months: number, now = Date.now(), source = "payment") {
  const s = normalizeEngine(sIn);
  const q = quoteWhatsappSubscription(s, months, now, "extend");
  if ("error" in q) return { state: s, error: q.error };
  const sub: WhatsappSubscription = { status: "active", startedAt: s.whatsappSub?.startedAt ?? now,
    expiresAt: q.newExpiresAt!, months: (s.whatsappSub && s.whatsappSub.expiresAt > now ? s.whatsappSub.months : 0) + months,
    pricePerMonthBdt: WHATSAPP_MONTHLY_BDT, source };
  return { state: feed({ ...s, whatsappSub: sub } as EngineState, "notification", `WhatsApp subscription active until ${new Date(sub.expiresAt).toISOString().slice(0,10)} (${months} month(s) added via ${source}).`, now), sub, quote: q };
}
export function whatsappReminder(sIn: EngineState, now = Date.now()) {
  const s = normalizeEngine(sIn); const sub = s.whatsappSub;
  if (!sub) return { state: s, due: false, reason: "no_subscription" };
  const msLeft = sub.expiresAt - now;
  const due = msLeft <= 3 * 86400_000;
  if (!due) return { state: s, due: false, daysLeft: Math.ceil(msLeft / 86400_000) };
  if (sub.reminderQueuedFor === sub.expiresAt) return { state: s, due: true, queued: false, daysLeft: Math.max(0, Math.ceil(msLeft / 86400_000)) };
  const next: NormalizedEngine = { ...s, whatsappSub: { ...sub, status: msLeft <= 0 ? "expired" : "active", reminderQueuedFor: sub.expiresAt },
    emailQueue: [{ id: id("em"), kind: "whatsapp-renewal", subject: "WhatsApp subscription renewal", body: msLeft <= 0 ? "WhatsApp subscription expired — renew to reactivate." : `WhatsApp subscription expires in ${Math.ceil(msLeft/86400_000)} day(s) — renew (৳${WHATSAPP_MONTHLY_BDT}/month).`, at: now, status: "queued", detail: "Queued only — SMTP not connected, no email sent." }, ...s.emailQueue] };
  return { state: next, due: true, queued: true, daysLeft: Math.max(0, Math.ceil(msLeft / 86400_000)) };
}
/** Apply a PAID payment link's purpose to the wallet/WhatsApp, exactly
 *  once per link id, and queue an owner notification (not delivered). */
export function applyPaylinkActivation(sIn: EngineState,
  link: { id: string; purpose?: string; amountBdt: number; whatsappMonths?: number; creditAmount?: number },
  now = Date.now()): { state: EngineState; activated: boolean; duplicate?: boolean; detail: string } {
  const s = normalizeEngine(sIn);
  if (s.activatedPaylinks.includes(link.id)) return { state: s, activated: false, duplicate: true, detail: "Paylink already activated — duplicate ignored." };
  let next: NormalizedEngine = { ...s, activatedPaylinks: [link.id, ...s.activatedPaylinks],
    ownerNotifyQueue: [{ id: id("nt"), kind: "paylink-paid", text: `Payment link ${link.id} paid ৳${link.amountBdt} (${link.purpose ?? "general"}) — activated.`, refId: link.id, at: now, status: "queued", delivered: false }, ...s.ownerNotifyQueue] };
  let detail = "Owner notification queued (not delivered — no channel connected).";
  if (link.purpose === "credit") {
    const credits = link.creditAmount ?? link.amountBdt;
    const line: AttributedLedgerLine = { id: id("l"), type: "topup", credits, balanceAfter: next.credits + credits,
      note: `Payment link ${link.id} paid — +${credits} credits`, at: now, source: "paylink", channel: "payment-link", refId: link.id };
    next = { ...next, credits: next.credits + credits, hasPaidTopup: true, lowBalanceAlerted: false, assistantStopped: false, ledger: [line, ...next.ledger] };
    detail = `Wallet credited +${credits}. ${detail}`;
  } else if (link.purpose === "whatsapp") {
    const r = activateWhatsapp(next, link.whatsappMonths ?? Math.max(1, Math.round(link.amountBdt / WHATSAPP_MONTHLY_BDT)), now, `paylink ${link.id}`);
    if (r.error) return { state: s, activated: false, detail: r.error };
    next = normalizeEngine(r.state); detail = `WhatsApp activated/renewed. ${detail}`;
  }
  return { state: feed(next, "notification", `Payment link ${link.id} paid and activated (${link.purpose ?? "general"}).`, now), activated: true, detail };
}
