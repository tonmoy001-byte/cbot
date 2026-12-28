# cbot

Clean-room AI sales automation for Bangladeshi product and service businesses. Messenger first, Bangla/English/Banglish, catalog-grounded replies, orders, human handover, prepaid credits. Original name, branding, copy and code.

## Status: Phase 0 foundations

Built: landing page with Bangla/English toggle, demo login, dashboard shell (Work/Grow/Set up/Help), overview with mock trial/credits, 12-step setup checklist, business profile form, workspace/RBAC structure in code, seed demo shop, Prisma schema for MVP entities.

Not built yet: real auth, database connection, catalog editing, AI agent, Messenger/Instagram/WhatsApp channels, payments. Demo state is labelled in the UI. No fake success.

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
