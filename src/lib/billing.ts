import type { EngineState, FeedItem, LedgerLine } from "./conversation";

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

export const CREDIT_PACKS = [200, 500, 1000, 2000, 5000, 10000] as const;
export const MIN_TOPUP_BDT = 200;
export const MAX_TOPUP_BDT = 10000;
export const DEFAULT_LOW_BALANCE = 20;
export const TOPUP_TTL_MS = 30 * 60_000;
export const ADDONS = [
  { id: "shop", label: "Shop website domain", priceBdt: 1000, period: "month" },
  { id: "whatsapp", label: "WhatsApp official API number", priceBdt: 1000, period: "month" },
] as const;

export type PaymentMethod = "bkash" | "manual-qr";
export type TopupStatus = "pending" | "paid" | "failed" | "expired";
export type TopupOrder = {
  id: string; credits: number; amountBdt: number; method: PaymentMethod;
  status: TopupStatus; createdAt: number; expiresAt: number;
  providerRef?: string; paymentId?: string; paidAt?: number; note?: string;
};

let seq = 5000;
const id = (p: string) => `${p}${++seq}`;
const feed = (s: EngineState, kind: FeedItem["kind"], text: string, at: number): EngineState =>
  ({ ...s, feed: [{ id: id("f"), kind, text, at }, ...s.feed].slice(0, 60) });

export type NormalizedEngine = EngineState & {
  topups: TopupOrder[]; lowBalanceThreshold: number; lowBalanceAlerted: boolean;
  trialEndsAt: number | null; hasPaidTopup: boolean; addonInterest: string[];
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
  };
}

export const isLowBalance = (s: EngineState) =>
  s.credits <= (s.lowBalanceThreshold ?? DEFAULT_LOW_BALANCE);

/** Add one low-balance notification when crossing the threshold. */
export function checkLowBalance(sIn: EngineState, now = Date.now()): EngineState {
  const s = normalizeEngine(sIn);
  if (isLowBalance(s) && !s.lowBalanceAlerted) {
    return feed({ ...s, lowBalanceAlerted: true }, "notification",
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
): { state: EngineState; topup?: TopupOrder; error?: string } {
  const s = normalizeEngine(sIn);
  const err = validatePack(amountBdt);
  if (err) return { state: s, error: err };
  const topup: TopupOrder = {
    id: id("TOP-"), credits: amountBdt, amountBdt, method,
    status: "pending", createdAt: now, expiresAt: now + TOPUP_TTL_MS,
  };
  const next = feed({ ...s, topups: [topup, ...s.topups] }, "activity",
    `Top-up intent ${topup.id}: ৳${amountBdt} = ${amountBdt} credits via ${method === "bkash" ? "bKash" : "manual/Bangla QR"} — pending, no credit granted yet.`, now);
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
  const line: LedgerLine = {
    id: id("l"), type: "topup", credits: topup.credits, balanceAfter: credits,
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
export function usageCsv(ledger: LedgerLine[]): string {
  const rows = [...ledger].sort((a, b) => a.at - b.at).map((l) =>
    [new Date(l.at).toISOString(), l.type, l.type === "topup" ? l.credits : -l.credits, l.balanceAfter, l.note]
      .map(csvCell).join(","));
  return ["date,type,credits_delta,balance_after,note", ...rows].join("\n") + "\n";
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
  banglaQrPayeeName?: string; banglaQrPayeeAccount?: string;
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
  banglaQr: c.banglaQrPayeeName && c.banglaQrPayeeAccount ? "payee-configured" : "not_connected",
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
    return { ok: true, instructions:
      `Pay ৳${topup.amountBdt} to ${this.config.banglaQrPayeeName} (${this.config.banglaQrPayeeAccount}) via Bangla QR / bKash / Nagad / bank, reference ${topup.id}. Credits grant only after owner confirms reference + exact amount.` };
  }
  async verifyPayment(): Promise<VerifyPaymentResult> {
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

export const paymentAdapters = (c: PaymentConfig): Record<PaymentMethod, PaymentAdapter> => ({
  bkash: new BkashAdapter(c),
  "manual-qr": new ManualQrAdapter(c),
});
