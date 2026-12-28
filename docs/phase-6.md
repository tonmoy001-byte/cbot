# Phase 6 — Growth code, gated/demo-labelled

Date: 2026-12-28. Repo: tonmoy001-byte/cbot (public). Design: Award Design
Kit, Hallmark + Taste Skill tokens continued, zero keys.

## Included
- `src/lib/growth.ts`: follow-up sequences abandoned / unpaid /
  post-delivery / review with scheduler tick (`runDueFollowups`),
  23-hour window safety inside Meta's 24h window, opt-out (STOP /
  unsubscribe / বন্ধ) stops everything and excludes from broadcasts,
  sequences stop on customer reply and on order placed, duplicate
  enrollment blocked, sent steps labelled demo, no cold outreach —
  stale customers get `blocked-window`, nothing sent.
- Broadcasts: segments recent-23h / buyers / leads / all-opted-in,
  recipients computed inside window only, excluded count shown,
  window re-checked at send time, all-stale = blocked.
- Leads (status pipeline) + simple bookings (pending, human-confirmed,
  never auto-confirmed; product shop first).
- Courier adapters Steadfast + Pathao and SMS adapter, env-gated
  fail-closed `not_configured` with fetch never called; configured
  path verifies tracking code returned. Manual tracking/status works
  as demo; delivered triggers post-delivery + review enrollments.
- Analytics (`computeAnalytics`): conversations, AI/saved replies,
  handover rate, orders/conversion, revenue (cancelled excluded),
  avg order, credits spent/balance, cost per order, leads/bookings —
  from labelled demo data, maths real, numbers sample.
- UI: `/dashboard/growth` (follow-ups, broadcasts, leads, bookings,
  courier+SMS, activity) and `/dashboard/analytics`. Nav wired.
  Prisma: `FollowupEnrollment`, `Broadcast`, `Shipment` models +
  Lead/Booking fields (schema only, no DB touched).
  `.env.example` names: STEADFAST_*, PATHAO_*, SMS_*.

## Tests (tests/phase6.test.ts, 10 new, 56 total)
Due step sends in window + completes, stale window block, opt-out
stops/excludes, stop on reply/order (post-delivery survives order),
broadcast segment + excluded, window re-check at send, lead/booking
validation, courier/SMS not_configured fetch-never-called + injected
fetch tracking verify, delivered enrolls review, analytics maths.

## Mock vs real
Real: scheduler/sequence/window/opt-out/segment logic, adapters/HTTP
code, analytics maths, UI, tests. Mock/labelled: demo customers,
sent-demo messages, manual tracking, demo analytics numbers,
localStorage state. Absent: Steadfast/Pathao/SMS credentials
(owner-only), DB/queue worker, live Messenger sending. No real
message, consignment or SMS is sent or faked.

## Next decision
Phase 7 surfaces (website widget/shop, social, Instagram, WhatsApp
official API, TikTok) or deploy preview. Real growth sending needs
connected Messenger Page + DB/queue worker first.
