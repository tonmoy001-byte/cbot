# Phase 2 — Conversation core (simulated channel)

Date: 2026-12-28. Repo: tonmoy001-byte/cbot (public). Design: Award Design Kit, Hallmark + Taste Skill, Phase 0/1 tokens continued, zero keys.

## Included
- Inbox `/dashboard/inbox`: Needs you / Chats / Unread / Done tabs, simulated Messenger conversations, customer simulator with presets, human reply in human mode.
- 15s batching (`src/lib/conversation.ts`): each customer message resets timer, visible countdown, auto-flush, Flush now demo button. Batched messages = one reply, charged once.
- Saved reply before AI = 0 credit. Grounded mock AI reply = 1 demo credit. Failed AI job (simulated toggle) = 0, usage line written. Assistant stopped (trial/credit demo toggle) = no reply, no charge. Human mode = AI silent, no charge.
- Handover: unknown/no-match and manual takeover set human mode + needs-you + 30-min auto-revert timer; auto-revert returns to AI.
- Order flow from chat: product/qty/zone/discount-asked/name/phone/address, BD phone validation, stock check, totals + discount cap in code, COD receipt message, Orders page with status changes.
- Credits `/dashboard/credits`: balance, trial state, usage lines (ai-reply/saved-reply/failed-ai/handover), notifications + activity feed. Demo credit add labelled no payment.
- State persists in browser localStorage only.

## Tests (tests/phase2.test.ts)
Batching groups + charges once, saved reply free, failed AI no charge, stopped no reply/no charge, unknown handover + human stops AI, auto-revert, order total/discount cap/phone/stock validation.

## Mock vs real
Real: batching/handover/ledger/order logic in code, UI state, tests, routing.
Mock/labelled: Messenger channel, AI provider, credits/trial, customers/orders, localStorage.
Absent: Meta webhook/Page token, database, real model, payment, courier.

## Next decision
Phase 3 real Messenger needs user-only Meta app + Page token + app review. Do not start without user approval and secure token entry (never in chat).
