# Orion FULL-COMBINED gap compare (2026-12-28)

Skills: security-audit (guidance), karpathy-guidelines, hallmark (existing system kept).

## Already had
Auth/RBAC, catalog/shop/order/status, 15s batching, saved-reply slash/free, handover/notifications/activity, credit ledger/payment links/QR gated, fake-order, follow-ups/broadcasts, leads/bookings, knowledge, analytics, team presets, inventory/profit demo, instruction versions UI, teach loop, call adapter gated, comments hide/private/auto gated.

## Partial before -> built now (P0/P1)
- Comments: per-post off/note, delete/block decisions, DM lead intent, fix-reply suggestion (owner approval) in `src/lib/gaps.ts`, wired in Meta handler; Graph delete/block gated by token/PAGE_ID.
- Call desk: Today/To-call/Callbacks/Old queues, promised callbacks, caller permission, cost estimate (outbound ৳1/min, order-confirm ৳2). Telephony still gated, no fake call.
- Unknown-question queue: dedupe/count, teach draft, resolve only after draft.
- Saved replies: 300/100/5/10 limits, variable-missing block, conflict suppression, auto-build candidates (approval only).
- Special-offer product-code gate.
- Product landing page `/landing/<productId|sku>` catalog facts + order CTA; landing config validation.
- Operations UI tab summarising above, demo-labelled.

## Remaining gaps / gated
Live DB/auth persistence, Meta App Review/Page token, real model, bKash credentials, WhatsApp/courier/SMS/telephony providers, per-page live switches + Meta sales reporting live, call recordings/transcripts, shop domain/pixel plan. No fake send/pay.

## Product/order page flow (AiPraktor spec, demo-safe)
- Card: exactly 2 buttons Order/Details; with public origin Order→`/order/<id>`, Details→`/landing/<id>`; without origin postback payloads.
- Product page `/order/<id|sku>`: photo (https imageUrl or labelled placeholder), price, size/variant pick (out-of-stock disabled), delivery charge + ETA per zone, Buy Now → name/mobile/address → confirm, no messaging.
- Order lands `pending`, team notification queue entry (`delivered:false`, no fake send), customer bill + status link `/order/status/<id>?token=…` (token hashed, phone masked).
- Team status PATCH `/api/orders` gated by `CBOT_TEAM_DEMO_KEY` + `x-cbot-team-key` (503 if unset); status history syncs to customer link (15s poll). Transitions pending→confirmed→shipped→delivered / cancelled.
- Other products + See all (`/shop`, full catalog with Order/Details per card) on product/details pages.
- Tests: `tests/order-flow.test.ts` card→page→order Pending, status sync. Live plugs: DB persistence (replace in-memory orderStore), Meta send of bill/status to chat, real team notification delivery, dashboard-auth status UI.

## Complete layer (2026-12-28, everything missing built demo-safe/gated)
Skills: security-audit guidance, karpathy, hallmark (existing system).
- Have (logic+tests, demo state): comments precedence/per-post/DM funnel, call queues/cost/outcomes, unknown queue, saved-reply limits/conflict/candidates, offers/coupons/popup, landing/shop/order/status, inventory COGS/profit, payment links/ledger/statement/QR intent, instruction versions/rollback/health, fake-order, 15s debounce, leads/bookings, analytics detail, team presets/invites (hashed token), notifications queue, broadcast cards/test, knowledge chunk/file validation, copilot confirm, teach loop, welcome/cards, channel switches, Meta sales-report rule, inbox claim/labels/1h auto-return, shop config/look/pages/reviews/abandoned/stock-notify/funnel/plan-expiry, product CSV import, setup service, WhatsApp billing, credit-stop, widget domain allowlist, announcements unread, feedback attachments.
- Partial: UI is Operations-tab summary for new layer; persistence browser/in-memory until DB; product photos https URL or placeholder.
- Gated (adapter + `/api/complete/health`, `not_configured`, no fake success): DATABASE_URL; MODEL_PROVIDER/MODEL_NAME/MODEL_PROVIDER_API_KEY; META_PAGE_ID/META_PAGE_ACCESS_TOKEN/META_APP_SECRET/META_VERIFY_TOKEN; WHATSAPP_PHONE_NUMBER_ID/WHATSAPP_ACCESS_TOKEN; BKASH_APP_KEY/BKASH_APP_SECRET/BKASH_USERNAME/BKASH_PASSWORD; COURIER_PROVIDER/COURIER_API_KEY; TELEPHONY_PROVIDER/TELEPHONY_API_KEY/TELEPHONY_FROM_NUMBER; SMS_PROVIDER/SMS_API_KEY; SMTP_HOST/SMTP_USER/SMTP_PASS; STORAGE_BUCKET/STORAGE_ACCESS_KEY/STORAGE_SECRET_KEY; META_PIXEL_ID/META_CAPI_TOKEN; SHOP_CUSTOM_DOMAIN. Plus Meta App Review, bKash merchant approval, WhatsApp number approval.
- Schema: Coupon/ShopConfig/AbandonedCart/StockNotify/TeamInvite/SetupRequest/UnknownQuestion + migration `20261228120000_complete_layer` (prisma validate blocked offline: engine fetch; apply after DB set).
- Verify: tests 133/133, typecheck pass, lint 0 errors (1 pre-existing warning), build pass.

## Final match audit vs AiPraktor report (2026-12-28, after fixes)
Skills: security-audit guidance, karpathy-guidelines, hallmark (existing system). Risk plan: no fake live send/pay/call; gated adapters `not_configured`/queued; tokens hashed; money computed/capped in code; owner approval for teach/fix-reply/saved candidates.
Method: every report module audited same/partial/gated/missing (3 module audits), all credential-free mismatches fixed in scopes A/B/C + client-safe crypto fix. Regression: tests/match-a.test.ts (16), match-b (10), match-c (14). Verify: typecheck pass, lint 0 errors (10 warnings), tests 173/173, build pass.

| Module | Verdict | Notes |
|---|---|---|
| Saved replies | same (demo) | name/shortcut/scope/variables/productIds/limits, slash any mode, exact>keyword conflict suppress, suggest chip+toggle, candidates approval; AI rewrite gated model |
| Products/order page | same (demo) | 2-button card, size/delivery/ETA, Pending, bill+status sync, stock decrement/restore, discount needs offer code |
| Shop website | partial | search/category/variant cart/coupons/close/draft-live/slug/share/abandoned/stock-notify/fake-score wired; slug subdomain routing + domain/pixel gated, persistence demo |
| Website chat | partial | embed, allowlist enforced, 200/day, credit debit, cards; voice gated STT |
| Knowledge | same (demo) | paste/txt-md chunk, precedence, Ask box, indexing ledger; PDF/DOCX extraction + embeddings gated |
| Agent/instructions/teach/unknown | same (demo) | publish/rollback affects replies, thumbs wired, unknown record/resolve→knowledge, health checks |
| Welcome/cards/catalog | same (demo) | delay honoured, dynamic origin, receipt status, SKU match, validation/edit/photo |
| Billing/credit | partial | min ৳1000/terms/top-up again/statement attribution/low-balance queue/non-negative debit; settlement + email gated |
| Payment links/QR | partial | purpose credit/WhatsApp, /pay payer page, activation+owner queue, QR 60s payload; QR image/acquirer + settlement gated |
| WhatsApp cost | partial/gated | ৳1000/mo/number separate, prorate/renew/reminder, official vs QR risk; provider billing gated |
| Orders/courier/print/export | partial/gated | Approved/Ready/On-hold, bulk orchestration, print data, phone-safe export+lock; live booking gated, Pathao auth stub |
| Follow-ups/broadcasts | same (demo) | interest tiers/final offer/trend/switch; 24h audience/cards/test gate/offer context/switch; send gated |
| Leads | same (demo) | per-page switch default off, Follow-up stage, stats/star/untouched/search/Dhaka queue/detail/results/export permission |
| Bookings | same (demo) | price/serial/note/code, propose/reschedule/no-show/past/>24h warning/advance txn/search/export/print; delivery gated |
| Fake-order | partial | score at checkout, ban/unblock, compare, form timing; courier history data gated |
| Channels/sales reporting | partial/gated | per-page switches enforced, wrong-page reject, 15s wait, sales rule; connect/reconnect + live send gated Meta |
| Comments | partial/gated | precedence, keyword DM, per-post rules, lead record, fix-reply approval; Graph actions gated token |
| Call desk | partial/gated | queues/tasks/outcomes/cost/permission/on-duty; telephony/recordings gated |
| Notifications/activity | same (demo) | queue assign/done/open-chat, structured activity, real badge |
| Analytics | same (demo) | messages/agent/team, resolution labelled, peak hour, first reply |
| Team/groups/RBAC | partial | report taxonomy incl billing, nav filter, invite token once+accept; email/account creation gated DB/SMTP |
| Announcements/feedback/setup | same (demo) | banner/popup/list/read, category/voice/screenshot validation, setup state machine+tick box; storage/email gated |
| Inbox states | same (demo) | Waiting/Unread/Open/Done/Later, claim guard, labels, 1h silence auto-return |
| Inventory | partial | cost value/COGS, purchase/transfer API, stock-notify; persistence demo |

Counts: 24 modules — same (demo) 11, partial 13, missing 0. Every partial is persistence (in-memory/browser until DB) or a credential-gated external action; no fixable logic mismatch left known.
Exact gated-only plugs: DATABASE_URL; MODEL_PROVIDER/MODEL_NAME/MODEL_PROVIDER_API_KEY; META_PAGE_ID/META_PAGE_ACCESS_TOKEN/META_APP_SECRET/META_VERIFY_TOKEN + App Review; WHATSAPP_PHONE_NUMBER_ID/WHATSAPP_ACCESS_TOKEN; BKASH_APP_KEY/BKASH_APP_SECRET/BKASH_USERNAME/BKASH_PASSWORD (+Nagad/card/bank merchant, Bangla QR payee+acquirer GUI, CBOT_OWNER_KEY); COURIER_PROVIDER/COURIER_API_KEY (Steadfast/Pathao OAuth+store); TELEPHONY_PROVIDER/TELEPHONY_API_KEY/TELEPHONY_FROM_NUMBER; SMS_PROVIDER/SMS_API_KEY; SMTP_HOST/SMTP_USER/SMTP_PASS; STORAGE_BUCKET/STORAGE_ACCESS_KEY/STORAGE_SECRET_KEY; META_PIXEL_ID/META_CAPI_TOKEN; SHOP_CUSTOM_DOMAIN. Prisma schema fields added, migration not generated (engine offline) — generate after DB set.
