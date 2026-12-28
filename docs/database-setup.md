# Database + real auth setup — owner-only steps (Phase 9)

Code is ready and gated. Without `DATABASE_URL` cbot stays in labelled
demo mode (no real accounts, state resets). Never paste secrets in chat
or commit them; values go only in Vercel/Supabase env settings.

## 1. Create PostgreSQL (Supabase)
1. supabase.com → New project (name `cbot`, strong DB password, region
   closest to Bangladesh e.g. Singapore). Save the DB password in your
   password manager — it is shown once.
2. Project → Settings → Database → Connection string:
   - **Transaction pooler** URI (port 6543, `?pgbouncer=true`) → `DATABASE_URL`
   - **Direct** URI (port 5432) → `DIRECT_URL`
3. Supabase → Authentication is NOT used; cbot has its own email/password
   auth (bcrypt + httpOnly session cookie). Turn OFF public signups in
   Supabase Auth settings so nobody registers there by mistake.

## 2. Vercel env (Production only)
Vercel → cbot → Settings → Environment Variables → Production:
- `DATABASE_URL` = pooler URI from step 1
- `DIRECT_URL` = direct URI from step 1
- `CHANNEL_ENCRYPTION_KEY` = 32 random bytes base64
  (generate: `openssl rand -base64 32`) — encrypts Page tokens at rest.
  Losing it means re-connecting channels; never change it casually.
- Optional: `CBOT_WORKSPACE_SLUG`, `CBOT_WORKSPACE_NAME` for the first
  Messenger workspace auto-created on the first persisted webhook.

## 3. Apply migration (once)
From a machine with the repo + env set (never commit `.env`):
```bash
npm install
npx prisma migrate deploy   # applies prisma/migrations/20261228000000_init
npx prisma generate
```
Or paste `prisma/migrations/20261228000000_init/migration.sql` into
Supabase SQL Editor and run it once, then still run `prisma migrate
deploy` later so Prisma records it — do not run both against fresh DB
without checking `_prisma_migrations`.

## 4. Redeploy + verify
1. Vercel → Deployments → Redeploy (env changes need a new deployment).
2. Open `/api/db/health` → `configured:true, reachable:true, mode:"database"`.
3. Open `/login` → Register shop (shop name, email, password ≥8).
   You become OWNER of a new workspace with 50 trial credits.
4. Message the CYBER COVE Page again: conversation/message/ledger rows
   now persist in PostgreSQL (Supabase Table Editor → Conversation).

## Security notes
- Passwords bcrypt-hashed; session cookie httpOnly, DB stores SHA-256 only.
- Every repository query is workspace-scoped from the session membership.
- Platform admin API requires ADMIN+ session when DB is connected.
- Page tokens: env today; on first persisted webhook the token is stored
  AES-256-GCM encrypted in `Channel.tokenEncrypted` if the key is set,
  otherwise only `tokenRef=env:PAGE_ACCESS_TOKEN` (no plaintext in DB).
- Queue/worker still pending: batching uses `after()` (3s) until a real
  queue lands; DB persistence is the durable part now.
