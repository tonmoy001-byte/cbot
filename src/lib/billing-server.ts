import { seedEngine, type EngineState } from "./conversation";
import { normalizeEngine } from "./billing";

/**
 * Server-side billing store for API routes. In-memory only until the
 * database phase — resets on restart, documented honestly. Credit grant
 * still goes through confirmTopup idempotency.
 */
const g = globalThis as unknown as { __cbotBilling?: EngineState };
export function billingStore(): EngineState {
  if (!g.__cbotBilling) g.__cbotBilling = normalizeEngine(seedEngine());
  return g.__cbotBilling;
}
export function setBillingStore(s: EngineState) { g.__cbotBilling = s; }
