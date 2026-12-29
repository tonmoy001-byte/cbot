# cbot live-ready checklist (exact order)

Status 2026-12-29: code deployed https://cbot-ivory.vercel.app/ , Meta Page
token present (CYBER COVE demo), DB + real model NOT configured.
Check anytime: `GET /api/health` (booleans only). Never paste secrets in
chat — Vercel env settings / secure entry only, Production scope only.

## Step 1 (user-only, do this first): Supabase database
1. supabase.com → New project `cbot`, strong DB password (password manager),
   region Singapore. Free plan is fine for pilot: 500 MB, pauses after a
   week idle, NO automatic backups — export weekly (below). Pro ($25/mo)
   before real customers: no pause + daily backups kept 7 days.
2. Settings → Database → Connection string:
   Transaction pooler (6543, `?pgbouncer=true`) → `DATABASE_URL`;
   Direct (5432) → `DIRECT_URL`.
3. Vercel → cbot → Settings → Environment Variables (Production only):
   `DATABASE_URL`, `DIRECT_URL`,
   `CHANNEL_ENCRYPTION_KEY` (generate `openssl rand -base64 32`, keep safe —
   losing it means reconnecting channels),
   `CBOT_OWNER_KEY` (long random), `CBOT_TEAM_DEMO_KEY` (long random),
   `CBOT_WORKSPACE_SLUG=cbot-shop`, `CBOT_WORKSPACE_NAME=<shop name>`.
   Do NOT set `CBOT_ALLOW_DEMO_BRAIN_WRITE` in production.
4. Apply migrations once (repo machine, env set, never commit `.env`):
   `npm install && npx prisma migrate deploy && npx prisma generate`
   (5 migrations incl. `20261229140000_live_ready_drift`.)
5. Vercel → Redeploy. Verify `/api/health`: `db.reachable:true`.
6. Open `/login` → Register shop (password ≥10). You are OWNER.
   Dashboard now needs login; brain edits sync only for ADMIN+.
7. Message CYBER COVE Page: greeting → product price → follow-up.
   Check Supabase Table Editor: Conversation/Message/CreditLedger rows.

Backup: Free = manual `pg_dump "$DIRECT_URL" > cbot-YYYY-MM-DD.sql` weekly,
store outside Supabase. Pro = daily backups on; test one restore before
selling. PITR add-on (~$100/mo) only when order volume justifies it.

## Step 2 (user-only): real AI model key
Cheapest good Banglish (checked 2026-12-29, confirm before paying):
- Recommended one key: **OpenRouter** → `MODEL_PROVIDER=openrouter`,
  `MODEL_NAME=google/gemini-2.5-flash-lite` (~$0.10/$0.40 per 1M tokens;
  a reply ≈ 1–2k tokens in + ~150 out ≈ well under ৳0.10). If that model
  is unavailable to a new account, use `google/gemini-3.1-flash-lite`
  (~$0.25/$1.50) — still cheap, better Bangla.
- Direct Google AI Studio also works: `MODEL_PROVIDER=google`,
  `MODEL_NAME=gemini-2.5-flash-lite` (free tier may exist; paid same list).
- DeepSeek Flash is cheaper (~$0.02–0.09/$0.10–0.18) but Banglish quality
  and data routing are weaker — test before trusting.
Set `MODEL_PROVIDER_API_KEY` in Vercel Production, set a provider spend
limit (e.g. $5/mo pilot), redeploy, verify `/api/health` model configured,
then test Bangla + Banglish + English + unknown product (must not invent).
Model failure/unsafe reply automatically falls back to grounded engine.

## Step 3 (user-only): Meta App Review (before public customers)
App already exists (Unpublished), CYBER COVE connected, first reply proven.
1. developers.facebook.com → app → Settings Basic: Privacy Policy URL
   `https://cbot-ivory.vercel.app/privacy`, Data Deletion URL
   `https://cbot-ivory.vercel.app/data-deletion` (callback
   `/api/meta/data-deletion` is wired + signature-verified).
   Replace owner note on /privacy with business name/contact/retention/
   model provider first.
2. Messenger webhook callback `https://cbot-ivory.vercel.app/api/meta/webhook`,
   verify token = `META_WEBHOOK_VERIFY_TOKEN` env value, subscribe Page
   fields `messages`, `messaging_postbacks` (no `feed` until engagement scopes supported).
3. App Review request (updated scope list): `pages_show_list`,
   `pages_messaging`, `pages_manage_metadata`, `business_management`
   (also add it to the Login-for-Business Configuration + app use case)
   with screencast of
   real flow + AI disclosure. Do NOT submit `pages_read_engagement`/
   `pages_manage_engagement` — Meta rejected them as Invalid Scopes for
   this app (2026-12-29); comment automation stays paused until Meta
   supports + approves engagement access. Until approved only
   admins/testers work.
4. Long-lived Page token in env only; rotate if ever exposed.

## Step 4 (later, one at a time): money + channels
- bKash: merchant API credentials (sandbox first) → env in
  docs/billing-setup.md → sandbox top-up proof → production approval.
- WhatsApp official Cloud API: number + template approval →
  `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`,
  `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. No QR/linked-device route.
- Courier: Steadfast `STEADFAST_API_KEY/STEADFAST_SECRET_KEY` or Pathao
  client/store env. SMS/email/storage/pixel/domain: see `.env.example`.
Each plug: set env → redeploy → `/api/health` plug configured → one small
live test → only then tell customers it works.

## Deploy / rollback / monitoring
- Deploy: push main (Vercel auto) or Vercel Redeploy after env change.
  Verify `/`, `/shop`, `/order/p1`, `/api/health` = 200 + commit matches.
- Rollback: Vercel → Deployments → previous READY → Promote. DB migrations
  are additive; do not roll back DB without a backup restore plan.
- Watch: Vercel Logs events `meta_webhook`, `meta_reply_send`,
  `model_reply`, `meta_persist_failed`, `meta_data_deletion` (no message
  text/PII logged). Alert on repeated `meta_persist_failed`.
- Rate limits are per-instance in-memory today (auth/order/widget/brain);
  move to DB/Upstash before multi-shop scale. Queue worker for batching/
  follow-ups is still pending — `after()` + DB persistence is pilot-grade.

## Pilot gate (smallest live proof)
One test shop, real Page, DB on, model on: greeting, price, size stock,
delivery total, order name/phone/address, human handover, unknown product.
Measure reply quality + cost/reply + support load before selling.
