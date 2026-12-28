# Phase 0 — Foundations

Date: 2026-12-28. Repo: tonmoy001-byte/cbot (public, user approved keeping public).

Design skill used: Award Design Kit sequence, Hallmark + Taste Skill first, zero keys, no Blender/3D. Original warm-paper/deep-green/amber system, tokens in globals.css, no invented metrics/testimonials, demo state labelled.

## Included
- Landing `/` Bangla/English toggle, demo conversation preview with AI disclosure and no invented delivery total.
- Demo login `/login`, clearly local/demo, warns not to enter real password.
- Dashboard shell `/dashboard` Work/Grow/Set up/Help, later-phase items disabled with phase labels.
- Overview mock trial/credits/assistant-not-connected, setup progress, seed demo products.
- Setup checklist `/dashboard/setup`, 12 steps Bangla/English.
- Business profile `/dashboard/business`, demo save message, nothing persisted.
- RBAC roles owner/admin/agent/viewer + permission helper + tests.
- Prisma MVP schema, `.env.example` names only.

## Mock vs real
Real: Next.js app, routing, UI state, RBAC helper, tests, schema file.
Mock/labelled: auth session, workspace, trial, credits, products, business save.
Absent: database, Meta, WhatsApp, AI provider, payment.

## Next decision
Approve Phase 1 catalog brain, and confirm first customer type: product shop, service booking, or both.
