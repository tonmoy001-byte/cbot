# Facebook Page connect (OAuth) — owner setup

Shop owners connect their own Page from Dashboard → Channels →
**Connect Facebook Page**. Minimum permissions only (no business portfolio,
Instagram, posting, or ads access like broad competitor integrations).

## How it works in code
1. Owner/admin clicks Connect → `/api/meta/oauth/start` creates a random,
   single-use, 10-minute state (SHA-256 hash in DB, bound to user+workspace)
   and redirects to Facebook Login.
2. Facebook redirects to `/api/meta/oauth/callback`. Server validates state
   + session, exchanges the code server-side (app secret never in browser),
   upgrades to a long-lived user token, lists Pages from `/me/accounts`.
   Asset-scoped grants (owner picks specific Pages in Facebook Login for
   Business) and Business-Portfolio-only access can leave `/me/accounts`
   empty even after consent (live 2026-12-29); the callback then falls
   back to `debug_token` `granular_scopes` `pages_messaging`
   `target_ids` -> Page node `access_token`, then
   `me/businesses` -> `owned_pages`/`client_pages`. Every candidate
   still passes the same Page-token verification + webhook subscribe.
   Facebook Login for Business may return `MESSAGING` task or omit
   `tasks`, so a Page is accepted when it has a Page token that
   `debug_token` verifies for this app + Page with `pages_messaging`
   capability (explicit analyze-only Pages are rejected).
3. Owner picks a Page (always confirms, even if only one). Pending Pages are
   stored AES-256-GCM encrypted; picker uses an httpOnly cookie.
4. `/api/meta/oauth/select` subscribes the Page to webhook fields
   `messages,messaging_postbacks` via Graph API. Only on success is the
   channel marked `connected` with the Page token encrypted at rest
   (`CHANNEL_ENCRYPTION_KEY`). One connected Page → one workspace
   (code check + partial unique index).
5. Webhook routes Page ID → workspace/brain/token from DB. The env Page
   (`META_PAGE_ID` + `PAGE_ACCESS_TOKEN`, CYBER COVE legacy) still works as
   fallback to the primary workspace. Unknown/disconnected Pages are rejected.
6. Disconnect unsubscribes (best effort), wipes the stored token, and marks
   the channel `disconnected`.

## Permissions requested (and why)
- `pages_show_list` — list Pages the owner manages for the picker.
- `pages_messaging` — receive/send Messenger customer replies.
- `pages_manage_metadata` — subscribe Page to webhook fields.
- NOT requested: `pages_read_engagement` / `pages_manage_engagement`.
  Live Facebook Login rejected them as **Invalid Scopes** for this
  app/use case (2026-12-29), blocking the whole connect flow. Comment
  automation is therefore paused/degraded honestly (Channels UI says so;
  a failed Graph comment action is reported as failed and captures no
  lead) until Meta supports + approves engagement access for this app.
  Only then re-add the scopes, the `feed` webhook field, and App Review
  entries for them.

Not requested: `business_management`, Instagram scopes, content publishing,
ads, email. Add a scope only when a shipped feature truly needs it.

## Meta app settings the owner must set (user-only)
App: **cbot** (ID in `META_APP_ID`). In developers.facebook.com:
1. Add product **Facebook Login for Business** (and Messenger, already
   added), then create a **Configuration** — this is the step that makes
   Page selection work for other shop owners:
   - App dashboard → Facebook Login for Business → **Configurations** →
     Create configuration.
   - Login variation: **General** (not WhatsApp Embedded Signup).
   - Access token type: **User access token** (not system user).
   - Assets: **Facebook Pages** (allow selecting specific Pages).
   - Permissions: exactly `pages_show_list`, `pages_messaging`,
     `pages_manage_metadata`. Do not add engagement/business/Instagram
     permissions (engagement scopes were rejected live as Invalid).
   - Save, copy the numeric **Configuration ID**, set it in Vercel
     Production env as `META_LOGIN_CONFIG_ID` (not a secret, but env
     only — never hardcode), redeploy. The OAuth dialog then sends
     `config_id`, so owners get the Page-picker asset flow Meta expects.
   - If the dashboard offers no Pages asset type for this app/use case,
     note the exact options shown; the granular/business fallbacks in
     code still apply, but public launch needs the configuration.
2. Facebook Login → Settings → **Valid OAuth Redirect URIs**: add exactly
   `https://cbot-ivory.vercel.app/api/meta/oauth/callback`
   (must match `META_OAUTH_REDIRECT_URI` env character-for-character).
   Enable **Client OAuth Login** and **Web OAuth Login**. Do not add
   wildcard or http URIs.
3. App domains: `cbot-ivory.vercel.app`. Privacy Policy URL
   `https://cbot-ivory.vercel.app/privacy`, Data Deletion
   `https://cbot-ivory.vercel.app/data-deletion` (already set).
4. Messenger webhook callback stays
   `https://cbot-ivory.vercel.app/api/meta/webhook`, fields
   `messages`, `messaging_postbacks` (no `feed` until engagement
   scopes are supported/approved).
5. Env in Vercel (Production, secret where applicable). Required for
   Facebook connect: `META_APP_ID`, `META_APP_SECRET`,
   `CHANNEL_ENCRYPTION_KEY` (32-byte base64/hex recommended; any strong
   generated secret of 32+ characters also works). Plus
   `META_WEBHOOK_VERIFY_TOKEN` for the webhook. Optional:
   `META_LOGIN_CONFIG_ID` (configuration id from step 1; strongly
   recommended), `META_OAUTH_REDIRECT_URI` (defaults to the callback above;
   `NEXT_PUBLIC_SITE_URL` may override the origin). Earlier `FB_APP_ID`/
   `FB_APP_SECRET`/`FB_VERIFY_TOKEN` names are accepted as aliases.
   Legacy `PAGE_ACCESS_TOKEN`/`META_PAGE_ID` keep CYBER COVE working.
   `/api/health` → `meta.facebookConnectMissing` lists any blocking env
   names (never values).

## Who can connect today vs public launch
- **Now (app Unpublished/In development):** only app admins/developers/
  testers can complete Facebook Login and message the Page through the app.
  Add pilot shop owners under App roles → Testers (they must accept).
- **Public shop owners:** submit App Review for the three scopes above (`pages_show_list`, `pages_messaging`, `pages_manage_metadata` — updated list, no engagement scopes) with a
  screencast of the real flow (register → Channels → Connect → pick Page →
  customer messages Page → AI reply → order in dashboard), test-user
  credentials for reviewers, and clear use-case text per scope. After
  approval, Publish / switch the app to Live. Business verification may be
  required by Meta for advanced access.

## Failure behaviour (honest, fail-closed)
Missing env/encryption key, denied login, expired/reused state, no
manageable Page, Page already connected to another workspace, or failed
webhook subscription → error shown in Channels, nothing marked connected,
no token stored in plaintext, no fake success.
