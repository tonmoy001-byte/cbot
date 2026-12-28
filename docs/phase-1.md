# Phase 1 — Catalog brain (product shop first)

Date: 2026-12-28. Repo: tonmoy001-byte/cbot (public). Design: Award Design Kit, Hallmark + Taste Skill, Phase 0 tokens continued, zero keys.

## Included
- Products `/dashboard/products`: categories, photo placeholder tiles, stock +/-, variant stock (size/colour), add/delete product, add category. Demo edits persist in browser localStorage only.
- Knowledge `/dashboard/knowledge`: FAQ CRUD + saved replies CRUD. Saved replies match before AI, mock credit 0.
- Delivery `/dashboard/delivery`: zone charges, free-above threshold, offers with discount cap enforced in code (`cappedDiscount`/`quote` in `src/lib/catalog.ts`).
- Agent Desk `/dashboard/agent-desk`: instruction draft/publish/rollback versions, mock indexing job labelled, answer-health checks, test chat.
- Deterministic mock AI (`answer()`): grounded only in catalog/knowledge/delivery/offers. Bangla/Banglish/English detection. Unknown product, stock-out size, fake discount above cap, missing delivery zone all handled without inventing price/discount/stock/delivery. Handover on no match.

## Grounding tests (tests/phase1.test.ts)
Unknown product, out-of-stock size, discount cap maths (৳500 ask → ৳100 cap, total ৳1,410), delivery total (৳1,450+৳60=৳1,510, free above ৳2,000), saved reply before AI free, Bangla/Banglish/English, stock-out, knowledge, answer-health all pass.

## Mock vs real
Real: grounding/discount/total logic in code, UI state, tests, routing.
Mock/labelled: AI provider (deterministic rules), indexing (no embeddings), auth/workspace, credits, photo placeholder, localStorage persistence.
Absent: database, Meta/WhatsApp, real model, payment, photo upload.

## Next decision
Approve Phase 2 conversation core simulated (inbox, 15s batching, order flow, handover, credit ledger).
