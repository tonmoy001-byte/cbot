# Meta Messenger setup — owner-only steps (Phase 3, keys later)

Code is ready and fail-closed. Nothing sends until the owner completes this.
Never paste tokens/secrets in chat or commit them to git. Env names only are
in `.env.example`; real values go in the hosting provider's env settings or a
local `.env.local` (git-ignored).

## 1. Create the Meta app
1. developers.facebook.com → My Apps → Create App → Business type.
2. Add the Messenger product. Note the App ID (`META_APP_ID`) and App Secret
   (`META_APP_SECRET`) from Settings → Basic.

## 2. Connect the Facebook Page
1. Messenger → Settings → Access Tokens → connect your Page.
2. Generate the Page access token (`PAGE_ACCESS_TOKEN`) and note the Page ID
   (`META_PAGE_ID`). Use a test/demo Page first, not a real business Page.
3. Long-lived token: exchange via Graph API token tools per Meta docs; store
   only in server env.

## 3. Webhook
1. Deploy cbot to a public HTTPS domain first (webhook needs a real URL).
2. Messenger → Settings → Webhooks → callback URL:
   `https://<your-domain>/api/meta/webhook`
3. Verify token: invent a random string, set it as
   `META_WEBHOOK_VERIFY_TOKEN` in env and paste the same value in Meta.
4. Subscribe the Page to fields: `messages`, `messaging_postbacks`.
   (`feed`/comments paused: engagement scopes were rejected as Invalid
   Scopes for this app — see docs/facebook-connect.md.)
5. Check `https://<your-domain>/api/meta/health` — booleans only, no secrets.

## 4. Permissions + app review (before public customers)
Request in App Review, with screencast of the real flow:
- `pages_show_list` — list Pages the owner manages (connect picker)
- `pages_messaging` — send/receive Messenger replies
- `pages_manage_metadata` — webhook subscription management
- `business_management` — portfolio owned/client Pages + Page tokens
  (portfolio Pages never appear in `/me/accounts`); must also be in the
  Facebook Login for Business Configuration (config_id replaces scope)
- NOT `pages_read_engagement`/`pages_manage_engagement`: rejected as
  Invalid Scopes for this app/use case (2026-12-29); do not submit them
  until Meta supports engagement access here.
Until approved, only app admins/testers can message the Page through the app.
Also set Privacy Policy URL (`/privacy`) and Data Deletion URL
(`/data-deletion`); callback `/api/meta/data-deletion` verifies the signed
request and deletes customer data. Replace the owner note on /privacy with
business name/contact/retention/model provider before submitting.

## 5. Behaviour already enforced in code
- Webhook GET handshake + POST `X-Hub-Signature-256` check (bad = 401,
  secret unset = 503).
- Duplicate provider message ids ignored.
- 15s batching, saved-reply free, grounded reply, handover (Phase 2 engine).
- 24h window: standard replies outside Meta's window blocked
  (`window_expired`).
- No Page token = `not_configured`, never a fake send.
- Comments: automation code exists (keyword → private reply, spam →
  hide, else public auto-reply) but is paused for connected Pages
  without engagement scopes; failures are reported honestly, no fake
  success or lead capture.
- Conversation/message/ledger persist when DATABASE_URL is set; dedupe and
  batching timers are still process-local (queue worker pending). Do not
  sell to public customers before DB + model + App Review (docs/live-ready.md).
