# Phase 7 — Surfaces code, gated/demo-labelled

Date: 2026-12-28. Repo: tonmoy001-byte/cbot (public). Design: Award Design
Kit, Hallmark + Taste Skill tokens continued, zero keys.

## Included
- Website chat widget: embed script `public/cbot-widget.js`
  (`<script src=".../cbot-widget.js" data-shop="demo" async></script>`),
  `/widget` chat page, `/api/widget/chat` POST + cursor polling
  GET `?visitorId=&after=<seq>`, **200 messages/visitor/day** limit
  (Asia/Dhaka day, 429 after), AI disclosure on first reply + header,
  catalog-grounded replies, "human" handover, voice button gated on
  Phase 4 STT adapter (disabled without model key, no fake transcript).
  Server store in-memory until DB phase.
- Shop website `/shop`: demo catalog (same products/prices/stock the AI
  uses), cart with stock cap, delivery zone + free-above, discount cap
  enforced in code, COD checkout with BD phone validation,
  pending-confirmation demo order, online payment gated (Phase 5 bKash).
  Totals never guessed without a delivery zone.
- Social scheduler `/dashboard/social`: composer + calendar (Asia/Dhaka)
  for Facebook/Instagram/TikTok, due-post check; publishing gated —
  due posts become `blocked-not-connected` with per-platform
  `not_configured`, never fake-published.
- Instagram adapter: DM reply via Meta Graph, needs IG_ACCESS_TOKEN +
  IG_USER_ID + app review, fail-closed.
- WhatsApp **official Business API only** (no linked-device/QR):
  webhook `/api/whatsapp/webhook` (verify challenge + signature,
  403/401/503 fail-closed), send adapter, free-form text only inside
  the 24h customer-service window, approved template outside.
  Needs WHATSAPP_ACCESS_TOKEN + WHATSAPP_PHONE_NUMBER_ID.
- TikTok comments adapter: reply gated on TIKTOK_ACCESS_TOKEN.
- `/dashboard/website` embed + channel status, `/api/surfaces/health`
  booleans only. Prisma `SocialPost` + `WidgetMessage` (schema only).
  `.env.example` names: IG_*, WHATSAPP_*, TIKTOK_*.

## Tests (tests/phase7.test.ts, 8 new, 64 total)
Widget disclosure/grounding/cursor, 200/day limit per visitor + Dhaka
reset, cart totals/free-above/discount+stock cap, COD validation,
scheduler create/due/calendar/publish-gated, IG/WhatsApp/TikTok
not_configured fetch-never-called, WhatsApp template window
(free-form inside 24h, template outside, configured template send via
injected fetch), WhatsApp webhook parser, IG configured send.

## Mock vs real
Real: widget limit/cursor/disclosure logic, cart/checkout maths,
scheduler/calendar, adapter/HTTP code, webhook verify/parser, UI, tests.
Mock/labelled: demo catalog/customers/orders, grounded mock AI,
localStorage/in-memory state. Absent: IG/WhatsApp/TikTok credentials
(owner-only), Meta app review, DB/queue worker, live sending/publishing,
online payment. No real message or post is sent or faked.

## Next decision
Phase 8 platform (public API/webhooks/MCP, audit, call desk, inventory
depth, hardening) or deploy preview. Live surfaces need owner-connected
accounts + DB/queue first.
