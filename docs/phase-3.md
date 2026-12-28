# Phase 3 — Messenger code, keys later (credential-gated)

Date: 2026-12-28. Repo: tonmoy001-byte/cbot (public). Design: Award Design
Kit, Hallmark + Taste Skill tokens continued, zero keys.

## Included
- `src/lib/meta.ts`: env config + health booleans, webhook GET challenge
  verify, `X-Hub-Signature-256` HMAC validation (timing-safe, fail closed),
  parser for messages/postbacks/feed comments (text/image/voice attachment
  types), bounded provider-message-id dedupe, 24h window check,
  `ChannelAdapter` interface + Graph API adapter (send text/cards/quick
  replies, comment reply/hide/private reply) returning `not_configured`
  without `PAGE_ACCESS_TOKEN` and `window_expired` outside 24h — no fake
  sends. Comment decision logic: keyword → private, spam → hide, else
  auto-reply with AI disclosure.
- Event handler wires parsed events into the Phase 2 engine (batching,
  saved-reply free, grounded reply, handover); simulator unchanged.
- Routes: `GET/POST /api/meta/webhook` (403 bad handshake, 401 bad
  signature, 503 secret unset, 15s batch timer then adapter send),
  `GET /api/meta/health`, `POST /api/meta/data-deletion` honest
  `not_configured` placeholder.
- UI: `/dashboard/channels` status Not connected + env checklist + owner
  connect steps + comments rules; nav Comments/Channels live.
  `/privacy` + `/data-deletion` honest placeholders.
- `.env.example`: added `PAGE_ACCESS_TOKEN`, `META_PAGE_ID`,
  `META_GRAPH_VERSION` names only. `docs/meta-setup.md`: owner-only Meta
  app/Page token/webhook/permissions/app-review steps.

## Tests (tests/phase3.test.ts)
Challenge verify good/bad, signature good/bad/missing-secret, parser
text/image/voice/postback/comment, dedupe, 24h window block,
not_configured send (fetch never called), Graph send with injected fetch,
comment keyword/hide/auto decisions, handler end-to-end reply attempt
not_configured + duplicate ignored + echo ignored.

## Mock vs real
Real: webhook verify/signature/parser/dedupe/window/adapter code, handler
wiring, health, UI status, tests.
Mock/labelled: AI provider (grounded mock), credits, customers, in-memory
server store (resets on restart).
Absent: Meta app/Page token/app review (owner-only), database, queue,
real model, payment. No fake success anywhere.

## Next decision
Owner: deploy to a domain + Meta app/Page token via secure env (test Page
first) per docs/meta-setup.md, or Phase 4 photo/voice code keys-later.
