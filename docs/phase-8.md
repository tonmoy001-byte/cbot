# Phase 8 — Platform code, gated/demo-labelled

Date: 2026-12-28. Repo: tonmoy001-byte/cbot (public). Design: Award Design
Kit, Hallmark + Taste Skill tokens continued, zero keys.

## Included
- Public API `/api/v1`: me, products (+create), orders (+create), customers,
  conversations (+POST mode ai/human), leads (+create), bookings (+create).
  Bearer `ak_test_`/`ak_live_` keys stored only as SHA-256 hashes, shown once,
  revocable, scopes read/write, mode isolation, **300 req/min/key** with
  rate headers, Idempotency-Key on POST (replay same body, 409 different),
  cursor pagination (limit ≤100), input validation (BD phone, integer BDT,
  length caps, 64KB body), OpenAPI 3.1 at `/api/v1/openapi.json`.
  Live keys disabled until real auth/DB (`PLATFORM_LIVE_KEYS_ENABLED`).
- Webhooks: https endpoints (localhost http allowed for dev), events
  order/lead/booking/product/conversation/test.ping, HMAC signature
  `X-Cbot-Signature: t=…,v1=…` with 5-min tolerance verify, delivery
  env-gated (`WEBHOOK_DELIVERY_ENABLED`) — blocked = nothing sent,
  3-attempt retry log when enabled. Secret shown once, hash stored.
  Note: demo signing uses the stored hash as HMAC key; production must
  store the secret encrypted and sign with it directly.
- MCP HTTP `POST /api/mcp`: JSON-RPC initialize, tools/list, tools/call
  (list_products, get_order, list_leads, set_conversation_mode), same
  Bearer key + rate limit. `GET /api/mcp` describes the endpoint.
- Audit log: hash-chained entries (prevHash → hash), tamper-evident,
  chain validity shown in Developers UI.
- Team groups + on-duty toggles; handover rings on-duty first (demo).
- Call desk: provider adapter env-gated (`CALL_PROVIDER_API_KEY` +
  `CALL_FROM_NUMBER`), not_configured = no call placed, call log demo.
- Inventory depth: suppliers, purchases (stock + cost), expenses,
  places (Main shop/Warehouse), stock levels, transfer guard, low-stock,
  profit summary demo maths (purchase cost, not per-order COGS yet).
- Hardening: security headers (CSP, nosniff, frame deny except /widget
  embed, referrer, permissions), poweredByHeader off, body size caps,
  validation everywhere new. Developers + Inventory dashboard pages.
  Prisma ApiKey/Webhook/Audit/Team/Supplier/Purchase/Expense/StockLevel/
  CallLog models (schema only).

## Tests (tests/phase8.test.ts, 11 new, 75 total)
Key hashing/live-gate/revoke, API routes + pagination, validation/scopes/
mode, rate limit + headers + reset, idempotency replay/conflict, webhook
https/HMAC/stale/gated/retry, MCP auth/list/call/errors, audit chain +
tamper, team on-duty + call gated, inventory purchase/transfer/profit,
OpenAPI coverage.

## Mock vs real
Real: API/auth/rate/idempotency/pagination logic, webhook signing/retry,
MCP handler, audit chain, inventory maths, headers, UI, tests.
Mock/labelled: demo workspace/data, in-memory store (resets on restart),
demo admin endpoint with no real login — **must be replaced by real auth
before production**. Absent: DB, real auth, live keys, webhook delivery
switch, call provider, queue worker. No real key/call/webhook is sent
or faked.

## Whole project status after Phase 8
Phases 0–8 code complete as gated/demo-labelled clean-room software:
foundations, catalog brain, simulated conversation, Messenger code,
photo/voice code, money code, growth, surfaces, platform. Remaining
real-world user-only work: database + real auth, deploy + domain,
Meta app/Page token + app review, model provider key, bKash API
credentials, courier/SMS/WhatsApp/IG/TikTok/call credentials, then
live tests one channel at a time.
