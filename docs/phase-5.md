# Phase 5 — Money code, credential-gated

Date: 2026-12-28. Repo: tonmoy001-byte/cbot (public). Design: Award Design
Kit, Hallmark + Taste Skill tokens continued, zero keys.

## Included
- `src/lib/billing.ts`: credit packs ৳200/500/1,000/2,000/5,000/10,000,
  custom ৳200–৳10,000, 1 credit = ৳1, top-up intent pending/paid/
  failed/expired (30-min TTL), idempotent credit grant (duplicate
  callback/confirm grants once), amount-mismatch + missing-reference
  rejection, ledger `topup` lines, low-balance alert threshold
  (default 20, once per crossing), trial expiry stops assistant even
  with balance, paid top-up reactivates, usage CSV export, invoice/
  receipt builder, monthly add-on placeholders shop/WhatsApp
  ৳1,000/mo interest-only, never charged.
- Payment adapters: `ManualQrAdapter` (Bangla QR payee env-gated,
  instructions only, owner confirms reference + exact amount) and
  `BkashAdapter` Tokenized Checkout (token grant → create → execute
  verify amount + merchantInvoiceNumber). Missing `BKASH_*` =
  `not_configured`, fetch never called, no fake paid state. Owner has
  a bKash merchant account, no API credentials yet.
- API: `POST /api/billing/topup` (intent, 503 when provider
  not_configured), `POST /api/billing/callback` (provider verify →
  idempotent grant, duplicate = already_paid), `GET /api/billing/health`
  (booleans only), `POST /api/billing/webhook` (503 without secret,
  401 bad HMAC signature, verified = acknowledged only, no grant).
  Server store in-memory until DB phase, documented.
- UI: `/dashboard/billing` packs/custom/method, top-up list with demo
  owner-confirm/fail, invoice/receipt + print, low-balance threshold,
  trial-end simulation, CSV download, add-on placeholders. Credits
  page: top-up link + CSV, topup lines shown `+`.
- Prisma: `TopupOrder` model + status enum (schema only, no DB touched).
  Owner steps: `docs/billing-setup.md`.

## Tests (tests/phase5.test.ts)
Pack bounds, intent grants nothing, grant once + duplicate idempotent,
amount mismatch/missing ref rejected, expired/failed never grant,
trial stop + paid reactivation, low-balance once/reset, CSV signed
deltas + escaping + honest invoice, bkash/manual not_configured with
fetch never called, bkash injected-fetch create/verify + mismatch.

## Mock vs real
Real: billing state machine, idempotency, adapters/HTTP code, API
routes, CSV/invoice, UI, tests. Mock/labelled: demo owner-confirm,
credits/customers, in-memory/localStorage state. Absent: bKash API
credentials (owner-only), Bangla QR payee, DB/queue, live payment.
No fake paid state anywhere.

## Next decision
Phase 6 growth (follow-ups, broadcasts, leads/bookings, courier/SMS,
analytics) or deploy preview. Real money needs owner bKash API
credentials + sandbox proof first.
