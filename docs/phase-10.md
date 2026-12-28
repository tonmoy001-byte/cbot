# P0 — Welcome sequence + cards (clean-room)

Customer-visible reply upgrade from the video-spec compare report. Original
copy/code; behaviour modelled on observed automation patterns only.

## What shipped
- **Sequence engine** (`src/lib/sequence.ts`): ordered steps — text, voice
  note, image, video, product cards, category buttons. Every welcome step is
  **free (credit 0)**, ledger line `welcome-sequence`.
- **First-message trigger, once per customer** (`welcomeSentAt` on the
  conversation; existing/seed customers are marked already-welcomed).
  Pure greeting on first message = sequence only, no duplicate greeting.
  Product question on first message = sequence, then grounded answer + card.
- **Editor** (`/dashboard/welcome`): on/off, reorder, add/delete, kind,
  text, public-https media URL with honest fallback note, product picker,
  live customer preview. Saves in browser (demo) until DB turn-on; server
  Messenger uses the seed config until then.
- **Media honesty**: voice/image/video steps need an owner-supplied public
  https URL. Without one the step sends its fallback text — never fake media.
  Product cards without a photo URL still send as generic templates.
- **Cards in flow**: product answer is followed by a card (photo if supplied,
  name, price, stock, code) with **Order korun / Details / Order page**
  buttons. Vague/clarify replies get category quick replies; category tap
  returns that category's carousel. Short respectful Bangla/Banglish lines.
- **Messenger wiring**: Graph generic template (carousel ≤10, buttons ≤3,
  postback + web_url), quick replies, media attachments, quick-reply and
  postback payload handling (`CBOT_ORDER:`, `CBOT_DETAILS:`,
  `CBOT_CATEGORY:`), whole reply sequence sent in order from the webhook
  `after()` flush. Card send failure falls back to text. No token =
  `not_configured`, nothing faked.
- **Order page + status link**: `/order/<productId>` public COD checkout
  (stock/phone/zone validated, totals in code, discount cap), pending order,
  `/order/status/<id>?token=…` with server-side token-hash check. In-memory
  demo store until DB turn-on. Chat order creation now appends a receipt card.
- **Saved-reply slash picker**: human reply box, type `/` to filter by
  shortcut/trigger/answer, tap to insert.
- **Widget**: first visitor message returns the welcome sequence too.
- **Schema**: `Sequence`/`SequenceStep`, `Conversation.welcomeSentAt`,
  `SavedReply.shortcut`, `Order.statusTokenHash` + migration
  `20261228100000_welcome_sequence` (owner applies with DB turn-on).

## Still gated / not claimed
- Real model quality/cost, photo/voice accuracy — untested live.
- Editor persistence per shop needs DB/auth turn-on (Phase 9 code, user env).
- Welcome media needs owner media URLs; seed steps are off with fallback text.
- Order store is in-memory demo until DB; status links die on restart.
- App Review still required before public customers get Messenger replies.
