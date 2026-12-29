# cbot

Clean-room AI sales automation for Bangladeshi product and service businesses. Messenger first, Bangla/English/Banglish, catalog-grounded replies, orders, human handover, prepaid credits. Original name, branding, copy and code.

## Status: P0 welcome sequence + cards live code, gated/demo-labelled — phases 0–9 + P0 complete

Built: Phase 0 foundations, Phase 1 catalog brain (products/knowledge/saved replies/delivery/offers/Agent Desk, grounded mock AI), Phase 2 simulated Messenger inbox with 15s batching, saved-reply free / AI reply 1 credit / failed+stopped+human no charge, handover + auto-revert, order flow with totals in code, credit ledger + usage lines, notifications/activity. Phase 3 Meta Messenger code keys-later: webhook verify + signature, event parser, dedupe, 24h window, Graph adapter fail-closed not_configured, comments logic, Channels page, privacy/data-deletion placeholders. Phase 4 photo/voice code keys-later: vision/STT/embeddings adapters fail-closed not_configured, mock providers simulator-only, photo match threshold + handover, voice transcript to grounded reply/order (text out, no TTS), photo 2 / voice 3 credits proposed, failed job 0 charge, Meta CDN SSRF/size/type download guard, Media settings page. Phase 5 money code: credit packs ৳200–৳10,000 (1 credit = ৳1), top-up pending/paid/failed/expired, idempotent grant once, amount-mismatch rejection, Bangla QR/manual + bKash Tokenized Checkout adapters fail-closed not_configured (merchant account exists, no API credentials yet), low-balance alerts, trial stop + paid reactivation, usage CSV, invoice/receipt, shop/WhatsApp ৳1,000/mo add-on placeholders not charged. Phase 6 growth code: follow-up sequences (abandoned/unpaid/post-delivery/review) with scheduler, 23h-window-only broadcasts, opt-out/stop-on-reply/order, leads + simple bookings, Steadfast/Pathao courier + SMS adapters fail-closed not_configured, manual tracking, delivered triggers review request, analytics from labelled demo data. Phase 7 surfaces code: website chat widget embed + cursor-polling chat API, 200 msgs/visitor/day, AI disclosure, voice gated on STT, shop catalog/cart/COD demo (payment gated), social scheduler calendar/composer FB/IG/TikTok publish gated not_configured, Instagram adapter via Meta gated, WhatsApp official Business API adapter/webhook/template gated (no linked-device/QR), TikTok comments adapter gated. Phase 8 platform code: public API /api/v1 (hashed test/live keys, 300/min, idempotency, pagination, OpenAPI), signed webhooks gated, MCP HTTP tools, hash-chained audit, team on-duty, call desk gated, inventory depth demo, security headers, Developers + Inventory pages. P0 welcome sequence + cards: free first-message sequence engine (text/voice/image/video/product cards/category buttons, media https-URL gated with text fallback), welcome editor + preview, cards in reply flow with Order/Details/order-page buttons, category carousel, public order page + status link + receipt card, saved-reply slash picker, Graph generic template/quick replies/media wiring. Gap compare built: per-post comments, call queues, unknown queue, saved-reply guards, special-offer gate, landing pages (docs/gaps-compare.md). Live checklist: docs/live-ready.md. See docs/phase-10.md, docs/phase-8.md, docs/phase-7.md, docs/phase-6.md, docs/phase-5.md, docs/billing-setup.md, docs/phase-4.md and docs/meta-setup.md (owner-only keys).

Not connected yet (owner-only): database connection (docs/database-setup.md), deploy/domain, real AI model, live Messenger connection (no Meta app/Page token yet), live Instagram/WhatsApp/TikTok channels, live payment (no bKash API credentials yet), live photo/voice provider (no model key yet), live courier/SMS (no Steadfast/Pathao/SMS credentials yet), queue worker. Demo/localStorage state is labelled in the UI. No fake success.

Deliberate differences: AI disclosure on, official WhatsApp Business API later (no linked-device route), discount cap and order totals enforced in code in later phases.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000

## Verify

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Architecture

Next.js App Router + TypeScript + Tailwind. PostgreSQL + Prisma schema in `prisma/schema.prisma` (no database touched in Phase 0). Later: queue/worker for webhook batching and jobs, model-router adapters (mock first), object storage for photos/voice.

Environment variable names only are in `.env.example`. Never commit real secrets.

## Phases

0 Foundations · 1 Catalog brain · 2 Conversation core simulated · 3 Real Messenger · 4 Photo/voice · 5 Money · 6 Growth · 7 Website/social/WhatsApp official · 8 API/webhooks/MCP/platform. One phase at a time, user approval before next.
