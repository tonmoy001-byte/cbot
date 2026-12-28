# Billing setup — owner-only steps

Status: no real payment connected. Owner has a bKash merchant account but
no API credentials yet. Never send credentials, passwords, OTPs or tokens
in chat — server env / secure entry only.

## bKash Tokenized Checkout (when API credentials arrive)
1. Apply for / activate Tokenized Checkout API access on the bKash
   merchant account; confirm MDR/fees and settlement account.
2. Get sandbox credentials first: username, password, app key, app secret.
3. Set server env (names in `.env.example`): `BKASH_MERCHANT_USERNAME`,
   `BKASH_MERCHANT_PASSWORD`, `BKASH_APP_KEY`, `BKASH_APP_SECRET`,
   `BKASH_BASE_URL` (sandbox first), `BKASH_CALLBACK_URL`
   (`https://<your-domain>/api/billing/callback` flow).
4. Test in sandbox: create top-up → pay → callback verify → credit
   granted exactly once; duplicate callback grants nothing; wrong amount
   rejected.
5. Switch `BKASH_BASE_URL` to production only after sandbox proof and
   owner approval. Rotate any credential ever exposed.

## Bangla QR / manual confirm
1. Set `BANGLA_QR_PAYEE_NAME` + `BANGLA_QR_PAYEE_ACCOUNT` in server env.
2. Customer pays with reference = top-up ID; owner/admin confirms in
   Billing with payment reference + exact amount. Mismatch = rejected.

## Webhook
Set `PAYMENT_WEBHOOK_SECRET` only when a real provider webhook is wired;
signature is HMAC-SHA256 hex of raw body in `x-cbot-signature`.
Webhook alone never grants credit — provider verification / owner
confirm does.
