# cbot

Clean-room AI sales automation for Bangladeshi product and service businesses. Messenger first, Bangla/English/Banglish, catalog-grounded replies, orders, human handover, prepaid credits. Original name, branding, copy and code.

## Status: Phase 4 photo/voice code, keys later (credential-gated)

Built: Phase 0 foundations, Phase 1 catalog brain (products/knowledge/saved replies/delivery/offers/Agent Desk, grounded mock AI), Phase 2 simulated Messenger inbox with 15s batching, saved-reply free / AI reply 1 credit / failed+stopped+human no charge, handover + auto-revert, order flow with totals in code, credit ledger + usage lines, notifications/activity. Phase 3 Meta Messenger code keys-later: webhook verify + signature, event parser, dedupe, 24h window, Graph adapter fail-closed not_configured, comments logic, Channels page, privacy/data-deletion placeholders. Phase 4 photo/voice code keys-later: vision/STT/embeddings adapters fail-closed not_configured, mock providers simulator-only, photo match threshold + handover, voice transcript to grounded reply/order (text out, no TTS), photo 2 / voice 3 credits proposed, failed job 0 charge, Meta CDN SSRF/size/type download guard, Media settings page. See docs/phase-4.md, docs/phase-3.md and docs/meta-setup.md (owner-only keys).

Not built yet: real auth, database connection, real AI model, live Messenger connection (no Meta app/Page token yet), Instagram/WhatsApp channels, payments, live photo/voice provider (no model key yet). Demo/localStorage state is labelled in the UI. No fake success.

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
