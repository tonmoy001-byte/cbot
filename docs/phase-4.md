# Phase 4 — Photo/voice code, keys later (credential-gated)

Date: 2026-12-28. Repo: tonmoy001-byte/cbot (public). Design: Award Design
Kit, Hallmark + Taste Skill tokens continued, zero keys.

## Included
- `src/lib/media.ts`: vision / STT / embeddings adapter interfaces;
  OpenAI-compatible HTTP adapters env-gated fail-closed
  (`MODEL_PROVIDER_API_KEY` + `VISION_MODEL` / `STT_MODEL` /
  `EMBEDDING_MODEL`, missing = `not_configured`, fetch never called);
  deterministic mock providers for the labelled simulator only — mock
  never runs on real webhook media.
- Photo: customer photo → match candidates + confidence → threshold
  (default 0.75, margin vs second candidate) → grounded price/stock
  text + product card, or handover naming no product/price. Proposed
  price 2 credits (`MEDIA_PHOTO_CREDITS`).
- Voice: voice note → STT transcript → same grounded reply/order flow
  (complete order parsed from transcript, totals in code). Reply is
  text/card only — no TTS. Proposed price 3 credits
  (`MEDIA_VOICE_CREDITS`).
- Ledger: `photo-match` / `voice-note` / `media-failed` lines. Failed,
  not-configured, stopped, human-mode and out-of-credits jobs charge 0.
- Attachment download guard: https Meta CDN allowlist
  (`.fbcdn.net`, `.facebook.com`, `.fbsbx.com`), IP/localhost/userinfo/
  non-443 port blocked, redirects refused, photo ≤10 MB `image/*`,
  voice ≤25 MB `audio/*`.
- Meta handler: image/audio attachments route through guarded download
  + media adapters, reply sent as card/text via Phase 3 adapter
  (still `not_configured` without Page token).
- UI: `/dashboard/media` provider status + pricing/threshold rules;
  Inbox photo/voice simulator presets (match, blurry low-confidence,
  unknown, provider-fail, voice price, voice full order, STT fail);
  health at `/api/meta/health` includes media booleans only.

## Tests (tests/phase4.test.ts)
Match + card + ledger, low-confidence/unknown/ambiguous handover with
no invented product, failed + not_configured 0 charge (fetch never
called), transcript reply + full-order creation charged once,
stopped/human no charge, env pricing/threshold, SSRF allowlist/block
list, download type/size caps, HTTP adapters with injected fetch and
candidate validation. Suite total 37/37.

## Mock vs real
Real: adapter interfaces, HTTP provider code, match decision, pricing/
ledger, download guard, handler wiring, UI status, tests.
Mock/labelled: simulator photo match + transcripts, credits, customers.
Absent: provider key/models (owner-only), live Bangla STT accuracy,
photo-match accuracy, DB/queue, payment. No fake match/transcript
outside the labelled simulator.

## Next decision
Phase 5 money code (credit packs, Bangla QR/bKash gated, usage CSV) or
deploy preview. Real media needs owner provider key + model choice +
accuracy test on a test Page.
