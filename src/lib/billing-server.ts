import { emptyEngine, type EngineState } from "./conversation";
import { normalizeEngine } from "./billing";
import type { PaymentLink } from "./paylinks";
import { timingSafeEqual } from "node:crypto";

/**
 * Server-side billing store for API routes. In-memory only until the
 * database phase — resets on restart, documented honestly. Credit grant
 * still goes through confirmTopup idempotency. Paylinks created via the
 * owner-gated API live here so /pay/<id> can resolve them; nothing here
 * is seeded/faked.
 */
const g = globalThis as unknown as { __cbotBilling?: EngineState; __cbotPaylinks?: PaymentLink[] };
export function billingStore(): EngineState {
  if (!g.__cbotBilling) g.__cbotBilling = normalizeEngine(emptyEngine());
  return g.__cbotBilling;
}
export function setBillingStore(s: EngineState) { g.__cbotBilling = s; }
export function paylinkStore(): PaymentLink[] {
  if (!g.__cbotPaylinks) g.__cbotPaylinks = [];
  return g.__cbotPaylinks;
}
export function setPaylinkStore(links: PaymentLink[]) { g.__cbotPaylinks = links; }
/** Owner gate for billing APIs: CBOT_OWNER_KEY env + x-cbot-owner-key
 *  header, fail-closed when env unset. Never accept key in body/query. */
export function ownerKeyOk(req: Request): boolean {
  const expected = process.env.CBOT_OWNER_KEY;
  if (!expected) return false;
  const given = req.headers.get("x-cbot-owner-key") ?? "";
  const a = Buffer.from(given), b = Buffer.from(expected); return a.length === b.length && timingSafeEqual(a, b);
}
