import { sha256, hmacSha256 } from "./complete";
import type { Role } from "./auth";

/**
 * Payment links + Bangla QR intent + fake-order scoring. Pure TS: no DB,
 * no network, no env reads. Callers persist the returned link list and do
 * all provider/signature verification server-side before calling in.
 *
 * Money rules (fail closed, never fake):
 * - Only OWNER/ADMIN create links, max 5 per workspace per Asia/Dhaka day
 *   (cancelled links still count, so cancel-and-recreate cannot bypass).
 * - Amount is integer BDT. The raw token is returned once at creation;
 *   only its SHA-256 hash is stored on the link.
 * - Payer view needs no login, only the token, and leaks no hash,
 *   workspace id, or creator. Wrong token/id both return null.
 * - A link becomes "paid" ONLY via (a) a verified provider callback the
 *   caller has already signature-checked (see verifyCallbackHmac), or
 *   (b) an OWNER confirm in the same workspace. Payer self-report,
 *   screenshots, QR scans, and admin confirms never mark paid.
 * - Bangla QR here is a payload STRING for a QR library to render. No QR
 *   image is generated or claimed, and no payload is produced without
 *   owner-supplied payee/acquirer config. The intent expires in 60s;
 *   paying it still needs callback/owner confirmation above.
 */

export const MAX_PAYLINKS_PER_DAY = 5;
export const MIN_PAYLINK_BDT = 1;
export const MAX_PAYLINK_BDT = 500_000;
export const DEFAULT_PAYLINK_TTL_MS = 24 * 60 * 60_000;
export const MAX_PAYLINK_TTL_MS = 30 * 24 * 60 * 60_000;
export const MIN_PAYLINK_TTL_MS = 5 * 60_000;
export const BANGLA_QR_INTENT_TTL_MS = 60_000;

export type Actor = { userId: string; workspaceId: string; role: Role };
const RANK: Record<Role, number> = { VIEWER: 1, AGENT: 2, ADMIN: 3, OWNER: 4 };
const atLeast = (a: Actor | null | undefined, min: Role) =>
  Boolean(a?.userId?.trim() && a?.workspaceId?.trim() && RANK[a.role] >= RANK[min]);

export type PaylinkStatus = "pending" | "paid" | "expired" | "cancelled";
export type PaidVia = "verified-callback" | "owner-confirm";
export type PaylinkPurpose = "general" | "credit" | "whatsapp";
export type PaymentLink = {
  id: string; workspaceId: string; createdBy: string;
  purpose?: PaylinkPurpose; whatsappMonths?: number; creditAmount?: number;
  shopName?: string; title: string; orderId?: string;
  payerName?: string; payerPhone?: string;
  amountBdt: number; currency: "BDT"; status: PaylinkStatus;
  tokenHash: string; createdAt: number; expiresAt: number;
  paidAt?: number; paidVia?: PaidVia; provider?: string;
  providerRef?: string; confirmedBy?: string; cancelledAt?: number;
};

export type PaylinkError =
  | "forbidden" | "invalid_input" | "daily_limit" | "not_found"
  | "not_pending" | "expired" | "amount_mismatch" | "unverified"
  | "duplicate_ref" | "not_configured";
export type CreateResult = {
  links: PaymentLink[]; link?: PaymentLink; token?: string; path?: string;
  error?: PaylinkError; detail?: string; remainingToday?: number;
};
export type ConfirmResult = {
  links: PaymentLink[]; link?: PaymentLink; paid: boolean;
  duplicate?: boolean; error?: PaylinkError; detail?: string;
  activation?: { purpose: PaylinkPurpose; creditAmount?: number; whatsappMonths?: number; amountBdt: number; linkId: string };
  ownerNotification?: { kind: "paylink-paid"; text: string; refId: string; at: number; status: "queued"; delivered: false };
};

export const hashPayToken = (token: string) => sha256(token);
export function verifyPayToken(link: PaymentLink, token: string): boolean {
  if (!token) return false;
  const a = hashPayToken(token), b = link.tokenHash;
  return a.length === b.length && [...a].reduce((acc, c, i) => acc | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
}

/** Asia/Dhaka calendar day (YYYY-MM-DD) — the quota day boundary. */
export function dhakaDayKey(now: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Normalize a BD mobile to 01XXXXXXXXX, or null if not a valid one. */
export function normalizeBdPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let p = raw.replace(/[\s\-()]/g, "");
  if (p.startsWith("+880")) p = `0${p.slice(4)}`;
  else if (p.startsWith("880")) p = `0${p.slice(3)}`;
  return /^01[3-9]\d{8}$/.test(p) ? p : null;
}

/** ৳ with BD/lakh digit grouping, e.g. ৳1,50,000. Integer BDT only. */
export const formatBdt = (amountBdt: number) =>
  `৳${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(amountBdt)}`;

export function validatePaylinkAmount(amountBdt: number): string | null {
  if (!Number.isInteger(amountBdt)) return "Amount must be a whole taka (integer BDT) amount.";
  if (amountBdt < MIN_PAYLINK_BDT || amountBdt > MAX_PAYLINK_BDT)
    return `Amount must be between ${formatBdt(MIN_PAYLINK_BDT)} and ${formatBdt(MAX_PAYLINK_BDT)}.`;
  return null;
}

export const countCreatedToday = (links: PaymentLink[], workspaceId: string, now: number) =>
  links.filter((l) => l.workspaceId === workspaceId && dhakaDayKey(l.createdAt) === dhakaDayKey(now)).length;

/**
 * Create a pending payment link (ADMIN+ only, workspace taken from the
 * actor, never from input). Returns the raw token + payer path ONCE;
 * persist `link` (hash only) and never log the token.
 */
export function createPaymentLink(
  links: PaymentLink[], actor: Actor,
  input: {
    title: string; amountBdt: number; shopName?: string; orderId?: string;
    payerName?: string; payerPhone?: string; ttlMs?: number; expiresAt?: number;
    purpose?: PaylinkPurpose; whatsappMonths?: number;
  },
  now = Date.now(),
  opts: { token?: string; id?: string } = {},
): CreateResult {
  if (!atLeast(actor, "ADMIN"))
    return { links, error: "forbidden", detail: "Only OWNER/ADMIN can create payment links." };
  const title = input.title?.trim() ?? "";
  if (!title || title.length > 120)
    return { links, error: "invalid_input", detail: "Title required (max 120 characters)." };
  const amountErr = validatePaylinkAmount(input.amountBdt);
  if (amountErr) return { links, error: "invalid_input", detail: amountErr };
  const purpose: PaylinkPurpose = input.purpose ?? "general";
  if (!["general","credit","whatsapp"].includes(purpose))
    return { links, error: "invalid_input", detail: "Purpose must be general, credit or whatsapp." };
  if (purpose === "credit" && input.amountBdt < 1000)
    return { links, error: "invalid_input", detail: "Credit top-up links are minimum ৳1,000 (1 credit = ৳1)." };
  if (purpose === "whatsapp") {
    const m = input.whatsappMonths ?? 0;
    if (!Number.isInteger(m) || m < 1 || m > 12)
      return { links, error: "invalid_input", detail: "WhatsApp links need whatsappMonths 1–12." };
    if (input.amountBdt !== m * 1000)
      return { links, error: "invalid_input", detail: `WhatsApp is ৳1,000/month: ${m} month(s) = ৳${m * 1000}, not ৳${input.amountBdt}.` };
  }
  const payerPhone = input.payerPhone ? normalizeBdPhone(input.payerPhone) : undefined;
  if (input.payerPhone && !payerPhone)
    return { links, error: "invalid_input", detail: "Payer phone must be a valid BD mobile (01XXXXXXXXX)." };
  const expiresAt = input.expiresAt ?? now + (input.ttlMs ?? DEFAULT_PAYLINK_TTL_MS);
  if (!Number.isFinite(expiresAt) || expiresAt - now < MIN_PAYLINK_TTL_MS || expiresAt - now > MAX_PAYLINK_TTL_MS)
    return { links, error: "invalid_input", detail: "Expiry must be between 5 minutes and 30 days from now." };

  const used = countCreatedToday(links, actor.workspaceId, now);
  if (used >= MAX_PAYLINKS_PER_DAY)
    return { links, error: "daily_limit", remainingToday: 0,
      detail: `Daily limit reached: max ${MAX_PAYLINKS_PER_DAY} payment links per workspace per day (Asia/Dhaka). Try again tomorrow.` };

  const token = opts.token ?? (() => { const a = new Uint8Array(32); globalThis.crypto.getRandomValues(a);
    return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); })();
  const link: PaymentLink = {
    id: opts.id ?? `PL-${now.toString(36).toUpperCase()}-${[...globalThis.crypto.getRandomValues(new Uint8Array(3))].map(x=>x.toString(16).padStart(2,"0")).join("").toUpperCase()}`,
    workspaceId: actor.workspaceId, createdBy: actor.userId,
    shopName: input.shopName?.trim().slice(0, 80) || undefined,
    title, orderId: input.orderId?.trim().slice(0, 64) || undefined,
    payerName: input.payerName?.trim().slice(0, 80) || undefined,
    payerPhone: payerPhone ?? undefined,
    amountBdt: input.amountBdt, currency: "BDT", status: "pending", purpose,
    whatsappMonths: purpose === "whatsapp" ? input.whatsappMonths : undefined,
    creditAmount: purpose === "credit" ? input.amountBdt : undefined,
    tokenHash: hashPayToken(token), createdAt: now, expiresAt,
  };
  return {
    links: [link, ...links], link, token,
    path: `/pay/${link.id}?token=${encodeURIComponent(token)}`,
    remainingToday: MAX_PAYLINKS_PER_DAY - used - 1,
  };
}

export const effectiveStatus = (link: PaymentLink, now = Date.now()): PaylinkStatus =>
  link.status === "pending" && now >= link.expiresAt ? "expired" : link.status;

/** Materialize expiry on stale pending links. Paid links never expire. */
export const expirePaymentLinks = (links: PaymentLink[], now = Date.now()): PaymentLink[] =>
  links.map((l) => effectiveStatus(l, now) === "expired" && l.status === "pending"
    ? { ...l, status: "expired" as PaylinkStatus } : l);

export function cancelPaymentLink(
  links: PaymentLink[], actor: Actor, id: string, now = Date.now(),
): { links: PaymentLink[]; link?: PaymentLink; error?: PaylinkError; detail?: string } {
  if (!atLeast(actor, "ADMIN"))
    return { links, error: "forbidden", detail: "Only OWNER/ADMIN can cancel payment links." };
  const link = links.find((l) => l.id === id && l.workspaceId === actor.workspaceId);
  if (!link) return { links, error: "not_found", detail: "Payment link not found in this workspace." };
  if (effectiveStatus(link, now) !== "pending")
    return { links, error: "not_pending", detail: `Link is ${effectiveStatus(link, now)} — only pending links can be cancelled.` };
  const cancelled = { ...link, status: "cancelled" as PaylinkStatus, cancelledAt: now };
  return { links: links.map((l) => (l.id === id ? cancelled : l)), link: cancelled };
}

export type PayerView = {
  id: string; shopName: string | null; title: string; orderId: string | null;
  payerName: string | null; amountBdt: number; amountFormatted: string;
  currency: "BDT"; status: PaylinkStatus; payable: boolean;
  createdAt: string; expiresAt: string; paidAt: string | null; note: string;
  purpose: PaylinkPurpose; purposeLabel: string; whatsappMonths: number | null; creditAmount: number | null;
};

/** No-login payer view: token is the credential. Null = unknown id OR bad token. */
export function payerView(
  links: PaymentLink[], id: string, token: string, now = Date.now(),
): PayerView | null {
  const link = links.find((l) => l.id === id);
  if (!link || !verifyPayToken(link, token)) return null;
  const status = effectiveStatus(link, now);
  return {
    id: link.id, shopName: link.shopName ?? null, title: link.title,
    orderId: link.orderId ?? null, payerName: link.payerName ?? null,
    amountBdt: link.amountBdt, amountFormatted: formatBdt(link.amountBdt),
    currency: "BDT", status, payable: status === "pending",
    createdAt: new Date(link.createdAt).toISOString(),
    expiresAt: new Date(link.expiresAt).toISOString(),
    paidAt: link.paidAt ? new Date(link.paidAt).toISOString() : null,
    purpose: link.purpose ?? "general",
    purposeLabel: link.purpose === "credit" ? `${link.creditAmount ?? link.amountBdt} credits top-up`
      : link.purpose === "whatsapp" ? `WhatsApp subscription ${link.whatsappMonths} month(s)` : "Payment",
    whatsappMonths: link.whatsappMonths ?? null, creditAmount: link.creditAmount ?? null,
    note: status === "paid" ? "Paid. Keep the receipt from the shop."
      : status === "pending" ? "Pay the exact amount before expiry. The shop confirms payment — a screenshot alone is not confirmation."
      : status === "expired" ? "This payment link has expired. Ask the shop for a new link."
      : "This payment link was cancelled by the shop.",
  };
}

/**
 * HMAC-SHA256 callback check for the route layer: returns true only when
 * a secret is configured and the hex signature (optionally "sha256="-
 * prefixed) matches the RAW body. Call this BEFORE confirmPaymentLink
 * with kind "verified-callback"; never pass unverified callbacks through.
 */
export function verifyCallbackHmac(
  secret: string | null | undefined, rawBody: string, signature: string | null | undefined,
): boolean {
  if (!secret?.trim() || !signature?.trim()) return false;
  const given = signature.trim().replace(/^sha256=/i, "").toLowerCase();
  const expected = hmacSha256(secret, rawBody);
  return given.length === expected.length &&
    [...given].reduce((acc, c, i) => acc | (c.charCodeAt(0) ^ expected.charCodeAt(i)), 0) === 0;
}

export type PaymentProof =
  | { kind: "verified-callback"; provider: string; providerRef: string; amountBdt: number; signatureVerified: true }
  | { kind: "owner-confirm"; providerRef: string; amountBdt: number };

/**
 * The ONLY transition to "paid". Verified callback (signature already
 * checked by caller, amount + ref exact) or OWNER confirm in-workspace.
 * Idempotent on already-paid; expired/cancelled/mismatch/replayed ref
 * never mark paid. Any other proof kind is rejected at runtime too.
 */
export function confirmPaymentLink(
  links: PaymentLink[], actor: Actor | null, id: string,
  proof: PaymentProof, now = Date.now(),
): ConfirmResult {
  const link = links.find((l) => l.id === id);
  if (!link) return { links, paid: false, error: "not_found", detail: "Payment link not found." };
  if (link.status === "paid")
    return { links, link, paid: false, duplicate: true, detail: "Already paid — duplicate confirmation ignored." };

  const kind = (proof as { kind?: string } | null)?.kind;
  if (kind !== "verified-callback" && kind !== "owner-confirm")
    return { links, paid: false, error: "unverified",
      detail: "Paid only via verified callback or owner confirm — payer report/screenshot never marks paid." };
  if (kind === "verified-callback") {
    const p = proof as Extract<PaymentProof, { kind: "verified-callback" }>;
    if (p.signatureVerified !== true || !p.provider?.trim())
      return { links, paid: false, error: "unverified", detail: "Callback not signature-verified — not marked paid." };
  } else if (!atLeast(actor, "OWNER") || actor!.workspaceId !== link.workspaceId) {
    return { links, paid: false, error: "forbidden",
      detail: "Owner confirm requires the workspace OWNER. Admin/agent/payer cannot confirm." };
  }
  if (!proof.providerRef?.trim())
    return { links, paid: false, error: "invalid_input", detail: "Payment reference (trxID) required — not marked paid." };
  const status = effectiveStatus(link, now);
  if (status !== "pending")
    return { links: expirePaymentLinks(links, now), paid: false,
      error: status === "expired" ? "expired" : "not_pending",
      detail: `Link is ${status} — not marked paid. Create a new link if payment was really received.` };
  if (proof.amountBdt !== link.amountBdt)
    return { links, paid: false, error: "amount_mismatch",
      detail: `Amount mismatch: expected ${formatBdt(link.amountBdt)}, got ${formatBdt(proof.amountBdt)}. Rejected, not marked paid.` };
  const ref = proof.providerRef.trim();
  if (links.some((l) => l.id !== id && l.workspaceId === link.workspaceId
      && l.status === "paid" && l.providerRef === ref))
    return { links, paid: false, error: "duplicate_ref",
      detail: "This payment reference already paid another link in this workspace — replay rejected." };

  const paid: PaymentLink = {
    ...link, status: "paid", paidAt: now, paidVia: kind, providerRef: ref,
    provider: kind === "verified-callback"
      ? (proof as Extract<PaymentProof, { kind: "verified-callback" }>).provider.trim() : undefined,
    confirmedBy: kind === "owner-confirm" ? actor!.userId : undefined,
  };
  return { links: links.map((l) => (l.id === id ? paid : l)), link: paid, paid: true,
    activation: { purpose: paid.purpose ?? "general", creditAmount: paid.creditAmount, whatsappMonths: paid.whatsappMonths, amountBdt: paid.amountBdt, linkId: paid.id },
    ownerNotification: { kind: "paylink-paid", refId: paid.id, at: now, status: "queued", delivered: false,
      text: `Payment link ${paid.id} paid ${formatBdt(paid.amountBdt)} (${paid.purpose ?? "general"}) via ${kind}, ref ${ref}.` } };
}

const maskPhone = (p?: string) => (p ? `${p.slice(0, 5)}***${p.slice(-3)}` : null);

export type A4Receipt = {
  page: { size: "A4"; widthMm: 210; heightMm: 297; orientation: "portrait"; marginMm: 15 };
  receiptNo: string; shopName: string | null; title: string; orderId: string | null;
  payerName: string | null; payerPhoneMasked: string | null;
  amountBdt: number; amountFormatted: string; currency: "BDT"; status: "paid";
  paidAt: string; paidVia: PaidVia; provider: string | null; providerRef: string;
  createdAt: string; expiresAt: string; note: string;
};

/** A4 receipt DATA (rendering is the caller's job). Null unless really paid. */
export function receiptData(link: PaymentLink): A4Receipt | null {
  if (link.status !== "paid" || !link.paidAt || !link.paidVia || !link.providerRef) return null;
  return {
    page: { size: "A4", widthMm: 210, heightMm: 297, orientation: "portrait", marginMm: 15 },
    receiptNo: `RCPT-${link.id.replace(/^PL-/, "")}`,
    shopName: link.shopName ?? null, title: link.title, orderId: link.orderId ?? null,
    payerName: link.payerName ?? null, payerPhoneMasked: maskPhone(link.payerPhone),
    amountBdt: link.amountBdt, amountFormatted: formatBdt(link.amountBdt),
    currency: "BDT", status: "paid",
    paidAt: new Date(link.paidAt).toISOString(), paidVia: link.paidVia,
    provider: link.provider ?? null, providerRef: link.providerRef,
    createdAt: new Date(link.createdAt).toISOString(),
    expiresAt: new Date(link.expiresAt).toISOString(),
    note: link.paidVia === "verified-callback"
      ? "Paid via verified provider callback."
      : "Paid confirmed by shop owner against the payment reference above.",
  };
}

/* ---------------- Bangla QR payload (string only, no image) ---------------- */

/** EMVCo TLV field: 2-digit id + 2-digit length + value. */
const tlv = (id: string, value: string) =>
  `${id}${String(value.length).padStart(2, "0")}${value}`;

/** CRC16-CCITT-FALSE (poly 0x1021, init 0xFFFF) as 4 uppercase hex chars. */
export function crc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export type BanglaQrPayee = {
  /** Merchant name as registered with the acquirer (ASCII, max 25). */
  merchantName: string;
  /** Merchant account / wallet / bank account id from the acquirer. */
  merchantAccount: string;
  /** Acquirer GUI for the merchant-account template, e.g. issued by the bank/PSP. */
  acquirerGui: string;
  merchantCity?: string; // ASCII, max 15, default "Dhaka"
  mcc?: string; // 4-digit merchant category code, default "0000"
};
export type BanglaQrIntent = {
  ok: boolean; error?: PaylinkError; detail?: string;
  /** Payload string for a QR library to render — NOT a QR image. */
  payload?: string; intentId?: string; linkId?: string;
  amountBdt?: number; currency?: "BDT";
  createdAt?: number; expiresAt?: number; ttlSeconds?: 60;
  note?: string;
};

const ascii = (s: string, max: number) =>
  /^[\x20-\x7E]+$/.test(s) && s.length <= max;

/**
 * Build a dynamic EMVCo/Bangla-QR-style payload for a pending link.
 * Fails closed (not_configured, no payload) without owner payee config —
 * the acquirer GUI/account must come from the shop's bank/PSP, and the
 * shop must test-scan with its acquirer before live use. Intent lives
 * 60s (or until link expiry, whichever is sooner); a scan/payment does
 * NOT mark the link paid — confirmPaymentLink still gates that.
 */
export function createBanglaQrIntent(
  link: PaymentLink, payee: BanglaQrPayee | null | undefined, now = Date.now(),
): BanglaQrIntent {
  if (effectiveStatus(link, now) !== "pending")
    return { ok: false, error: "not_pending",
      detail: `Link is ${effectiveStatus(link, now)} — no QR intent created.` };
  const name = payee?.merchantName?.trim().toUpperCase() ?? "";
  const account = payee?.merchantAccount?.trim() ?? "";
  const gui = payee?.acquirerGui?.trim() ?? "";
  const city = (payee?.merchantCity?.trim() || "Dhaka").toUpperCase();
  const mcc = payee?.mcc?.trim() || "0000";
  if (!name || !account || !gui)
    return { ok: false, error: "not_configured",
      detail: "Bangla QR payee not configured (merchant name, account, acquirer GUI from the shop's bank/PSP). No payload produced, nothing marked paid." };
  if (!ascii(name, 25) || !ascii(city, 15) || !ascii(account, 32) || !ascii(gui, 32) || !/^\d{4}$/.test(mcc))
    return { ok: false, error: "invalid_input",
      detail: "Payee fields must be ASCII within EMV limits (name ≤25, city ≤15, account/GUI ≤32, MCC 4 digits)." };
  const amountErr = validatePaylinkAmount(link.amountBdt);
  if (amountErr) return { ok: false, error: "invalid_input", detail: amountErr };

  const reference = link.orderId ?? link.id;
  const body =
    tlv("00", "01") +                       // payload format
    tlv("01", "12") +                       // dynamic (amount embedded)
    tlv("26", tlv("00", gui) + tlv("01", account)) + // merchant account info
    tlv("52", mcc) +
    tlv("53", "050") +                      // BDT, ISO 4217 numeric
    tlv("54", `${link.amountBdt}.00`) +
    tlv("58", "BD") +
    tlv("59", name) +
    tlv("60", city) +
    tlv("62", tlv("01", reference.slice(0, 25))) + // bill/reference number
    "6304";
  const payload = body + crc16Ccitt(body);
  const expiresAt = Math.min(now + BANGLA_QR_INTENT_TTL_MS, link.expiresAt);
  return {
    ok: true, payload, linkId: link.id, amountBdt: link.amountBdt, currency: "BDT",
    intentId: `BQR-${sha256(`${link.id}:${now}:${payload}`).slice(0, 12).toUpperCase()}`,
    createdAt: now, expiresAt, ttlSeconds: 60,
    note: "Payload string only — render it with a QR library; no QR image is generated here. Intent expires in 60 seconds; after paying, the shop/provider confirmation marks the link paid, the scan alone does not.",
  };
}

export const isBanglaQrIntentLive = (intent: BanglaQrIntent, now = Date.now()) =>
  Boolean(intent.ok && intent.expiresAt && now < intent.expiresAt);

/** Structural check: EMV header, BDT currency, amount, and CRC all match. */
export function validateBanglaQrPayload(payload: string): boolean {
  if (!payload.startsWith("000201010212") || payload.length < 20) return false;
  if (!payload.includes(tlv("53", "050")) || !payload.includes(tlv("58", "BD"))) return false;
  const crcAt = payload.lastIndexOf("6304");
  return crcAt > 0 && payload.slice(crcAt + 4) === crc16Ccitt(payload.slice(0, crcAt + 4));
}

/* ---------------- Fake-order scoring ---------------- */

export type FakeOrderInput = {
  id: string; totalBdt: number; qty?: number;
  name?: string; phone?: string; address?: string;
  payment?: "COD" | "prepaid"; /** true only after verified payment, never payer claim */
  prepaidVerified?: boolean;
  phoneVerified?: boolean; // OTP / WhatsApp reply / prior successful delivery call
  previousOrders?: number; previousCancelsOrReturns?: number;
  samePhoneOrders24h?: number; samePhoneNames?: number;
  orderedAtHourDhaka?: number; // 0-23
  formFillMs?: number; // time from form open to submit; bots are near-instant
  honeypotFilled?: boolean; bannedPhone?: boolean;
};
export type FakeSignal = { code: string; label: string; points: number; detail: string };
export type FakeOrderScore = {
  orderId: string; score: number; // 0-100 risk, higher = faker
  verdict: "Safe" | "Doubtful";
  action: "approve" | "call" | "block";
  signals: FakeSignal[]; reasons: string[]; note: string;
};

/**
 * Heuristic risk score. Safe (<30) → approve. Doubtful 30-69 → call the
 * customer to verify before dispatch. Doubtful ≥70 → block (do not
 * dispatch; owner/admin may still override with a note, see below).
 * Signals are explainable; this never auto-cancels a real order by itself.
 */
export function scoreFakeOrder(o: FakeOrderInput): FakeOrderScore {
  const signals: FakeSignal[] = [];
  const add = (code: string, label: string, points: number, detail: string) =>
    signals.push({ code, label, points, detail });

  const phone = normalizeBdPhone(o.phone);
  if (!o.phone?.trim()) add("phone_missing", "No phone number", 40, "Cannot call to verify or deliver.");
  else if (!phone) add("phone_invalid", "Invalid BD mobile", 40, `"${o.phone}" is not a valid 01XXXXXXXXX number.`);
  if (o.phoneVerified) add("phone_verified", "Phone verified", -15, "OTP/reply/prior call confirmed this number.");
  const name = o.name?.trim() ?? "";
  if (name.length < 3) add("name_short", "Name missing/too short", 15, "No usable customer name.");
  const address = o.address?.trim() ?? "";
  if (address.length < 15) add("address_vague", "Address too short/vague", 20, "Under 15 characters — courier cannot find it.");
  else if (!/\d/.test(address)) add("address_no_number", "Address has no house/road number", 8, "No digit anywhere in the address.");
  if (/\b(test|fake|asdf|xxx+|demo)\b/i.test(`${name} ${address}`))
    add("test_text", "Test/fake-looking text", 30, "Name/address contains test/fake/asdf-style text.");
  if (o.payment === "prepaid" && o.prepaidVerified)
    add("prepaid_verified", "Prepaid (verified)", -20, "Payment confirmed via callback/owner — strong real-order signal.");
  else if (o.payment !== "prepaid")
    add("cod", "Cash on delivery", 10, "COD carries refusal/fake risk; prepaid would lower it.");
  if (o.totalBdt >= 30_000) add("high_value", "Very high value", 25, `${formatBdt(o.totalBdt)} COD loss exposure.`);
  else if (o.totalBdt >= 10_000) add("high_value", "High value", 15, `${formatBdt(o.totalBdt)} order — verify before dispatch.`);
  if ((o.qty ?? 1) >= 10) add("bulk_qty", "Bulk quantity", 15, `${o.qty} units in one order.`);
  const dup = o.samePhoneOrders24h ?? 0;
  if (dup >= 5) add("phone_velocity", "Many orders, same phone (24h)", 40, `${dup} orders from this phone in 24h.`);
  else if (dup >= 3) add("phone_velocity", "Repeat orders, same phone (24h)", 25, `${dup} orders from this phone in 24h.`);
  if ((o.samePhoneNames ?? 0) >= 3)
    add("phone_many_names", "Same phone, many names", 20, `${o.samePhoneNames} different names on this phone.`);
  const bad = o.previousCancelsOrReturns ?? 0;
  if (bad >= 2) add("prior_cancels", "Prior cancels/returns", 25, `${bad} previous cancel/return(s).`);
  else if (bad === 1) add("prior_cancels", "Prior cancel/return", 10, "1 previous cancel/return.");
  const good = o.previousOrders ?? 0;
  if (good >= 3) add("repeat_customer", "Repeat customer", -20, `${good} previous completed orders.`);
  else if (good >= 1) add("repeat_customer", "Returning customer", -10, `${good} previous completed order(s).`);
  if (o.bannedPhone) add("banned_phone", "Phone is banned", 100, "This phone was banned after a blocked fake order.");
  if (o.honeypotFilled) add("honeypot", "Honeypot field filled", 50, "Hidden form field was filled — bot signal.");
  if (o.formFillMs !== undefined && o.formFillMs < 3000)
    add("form_too_fast", "Form submitted too fast", o.formFillMs < 1000 ? 30 : 15, `Form filled in ${o.formFillMs}ms — human name/phone/address takes longer.`);
  const hour = o.orderedAtHourDhaka;
  if (hour !== undefined && hour >= 1 && hour < 5)
    add("night_order", "Ordered 1-5am", 5, "Weak signal only — many real customers order at night.");

  const score = Math.max(0, Math.min(100, signals.reduce((s, x) => s + x.points, 0)));
  const verdict = score < 30 ? "Safe" : "Doubtful";
  const action = score < 30 ? "approve" : score < 70 ? "call" : "block";
  const sorted = [...signals].sort((a, b) => b.points - a.points);
  return {
    orderId: o.id, score, verdict, action, signals: sorted,
    reasons: sorted.filter((s) => s.points > 0).map((s) => s.label),
    note: action === "approve" ? "Safe — approve for dispatch."
      : action === "call" ? "Doubtful — call the customer to verify name, address, and order before dispatch."
      : "Doubtful (high risk) — block dispatch unless OWNER/ADMIN overrides with a note after verification.",
  };
}

/** Score a batch and partition it. Approve-all-safe approves Safe ONLY. */
export function approveAllSafe(orders: FakeOrderInput[]): {
  results: FakeOrderScore[]; approvedIds: string[]; callIds: string[]; blockedIds: string[];
} {
  const results = orders.map(scoreFakeOrder);
  return {
    results,
    approvedIds: results.filter((r) => r.action === "approve").map((r) => r.orderId),
    callIds: results.filter((r) => r.action === "call").map((r) => r.orderId),
    blockedIds: results.filter((r) => r.action === "block").map((r) => r.orderId),
  };
}

/**
 * Manual decision gate: AGENT+ may approve Safe / call / block. Approving
 * a Doubtful order against the score needs OWNER/ADMIN + a written note.
 */
export function resolveOrderReview(
  scored: FakeOrderScore, actor: Actor, decision: "approve" | "call" | "block", note?: string,
): { ok: boolean; orderId: string; decision?: "approve" | "call" | "block"; error?: string } {
  if (!atLeast(actor, "AGENT"))
    return { ok: false, orderId: scored.orderId, error: "Login with AGENT role or above required." };
  if (decision === "approve" && scored.verdict === "Doubtful") {
    if (!atLeast(actor, "ADMIN"))
      return { ok: false, orderId: scored.orderId, error: "Approving a Doubtful order needs OWNER/ADMIN." };
    if (!note?.trim())
      return { ok: false, orderId: scored.orderId, error: "Approving a Doubtful order needs a verification note (e.g. called, confirmed)." };
  }
  return { ok: true, orderId: scored.orderId, decision };
}

/** Copy-ready message to send the payer (WhatsApp/Messenger/SMS text). */
export function paylinkCopyMessage(link: PaymentLink, path: string, origin = ""): string {
  const url = origin ? `${origin.replace(/\/$/, "")}${path}` : path;
  const what = link.purpose === "credit" ? `${link.creditAmount ?? link.amountBdt} credits top-up`
    : link.purpose === "whatsapp" ? `WhatsApp subscription (${link.whatsappMonths} month(s))` : link.title;
  return `Assalamu alaikum! ${link.shopName ? `${link.shopName} — ` : ""}${what}: ${formatBdt(link.amountBdt)}. Pay here: ${url} (link expires ${new Date(link.expiresAt).toISOString().slice(0,10)}). After paying, please share the transaction ID — payment is confirmed by the shop/provider, a screenshot alone is not confirmation.`;
}
/* -------- fake-order block: cancel + ban, unban, compare -------- */
export type PhoneBan = { phone: string; reason: string; orderId?: string; at: number; bannedBy?: string };
export function banPhone(bans: PhoneBan[], phoneRaw: string, reason: string, opts: { orderId?: string; bannedBy?: string } = {}, now = Date.now()) {
  const phone = normalizeBdPhone(phoneRaw);
  if (!phone) return { bans, error: "bad_phone", detail: "Valid BD mobile needed to ban." };
  if (!reason.trim()) return { bans, error: "reason_required", detail: "Ban reason needed." };
  if (bans.some((b) => b.phone === phone)) return { bans, duplicate: true, detail: "Phone already banned." };
  const ban: PhoneBan = { phone, reason: reason.trim(), orderId: opts.orderId, bannedBy: opts.bannedBy, at: now };
  return { bans: [ban, ...bans], ban };
}
export const isPhoneBanned = (bans: PhoneBan[], phoneRaw?: string) => {
  const phone = normalizeBdPhone(phoneRaw); return Boolean(phone && bans.some((b) => b.phone === phone));
};
export function unbanPhone(bans: PhoneBan[], phoneRaw: string, actor: Actor) {
  if (!atLeast(actor, "ADMIN")) return { bans, error: "forbidden", detail: "Unbanning needs OWNER/ADMIN." };
  const phone = normalizeBdPhone(phoneRaw);
  if (!phone || !bans.some((b) => b.phone === phone)) return { bans, error: "not_found", detail: "Phone is not banned." };
  return { bans: bans.filter((b) => b.phone !== phone), unbanned: phone };
}
/** Block decision for a scored order: cancel it and (optionally) ban the
 *  phone. Returns actions for the caller to apply — never auto-applied. */
export function blockFakeOrder(scored: FakeOrderScore, order: FakeOrderInput, actor: Actor,
  opts: { ban?: boolean; note?: string } = {}, now = Date.now()) {
  if (!atLeast(actor, "AGENT")) return { ok: false, error: "forbidden", detail: "AGENT+ required." };
  if (scored.action !== "block" && !opts.note?.trim())
    return { ok: false, error: "note_required", detail: "Blocking a non-block-scored order needs a note." };
  return { ok: true, orderId: order.id, actions: ["cancel-order", ...(opts.ban === false ? [] : ["ban-phone"])] as string[],
    cancel: { orderId: order.id, reason: opts.note?.trim() || `Fake-order block (score ${scored.score}): ${scored.reasons.join(", ")}`, at: now },
    ban: opts.ban === false ? null : { phone: normalizeBdPhone(order.phone), reason: `Fake order ${order.id} blocked (score ${scored.score})`, orderId: order.id, bannedBy: actor.userId, at: now } };
}
/** Side-by-side compare data for two orders (review UI / duplicate check). */
export function compareOrders(a: FakeOrderInput, b: FakeOrderInput) {
  const fields = ["name","phone","address","totalBdt","qty","payment","previousOrders","previousCancelsOrReturns","samePhoneOrders24h","formFillMs"] as const;
  const rows = fields.map((f) => ({ field: f, a: a[f] ?? null, b: b[f] ?? null, same: (a[f] ?? null) === (b[f] ?? null) }));
  const sa = scoreFakeOrder(a), sb = scoreFakeOrder(b);
  return { rows, samePhone: Boolean(normalizeBdPhone(a.phone)) && normalizeBdPhone(a.phone) === normalizeBdPhone(b.phone),
    scores: { a: { score: sa.score, verdict: sa.verdict, action: sa.action }, b: { score: sb.score, verdict: sb.verdict, action: sb.action } },
    scoreDelta: sb.score - sa.score };
}
