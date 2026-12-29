import { NextResponse } from "next/server";
import {
  audit, callConfig, createApiKey, createWebhookEndpoint, deliverWebhook, emitWebhook,
  inventorySummary, onDutyAgents, publicKey, revokeApiKey, startCall, toggleOnDuty, verifyAuditChain,
} from "@/lib/platform";
import { platformStore } from "@/lib/platform-server";
import { databaseConfigured } from "@/lib/db";
import { sessionUser, requireRole } from "@/lib/repo";
import { sessionTokenFromCookie } from "@/lib/auth";
export const dynamic = "force-dynamic";
// Platform admin always requires a DB session with ADMIN+ in its workspace.
async function guard(req: Request) {
  if (!databaseConfigured()) return NextResponse.json({ error: "not_configured", detail: "Database is not connected." }, { status: 503 });
  const user = requireRole(await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))), "ADMIN");
  return user ? null : NextResponse.json({ error: "unauthorized", detail: "Login with ADMIN role required." }, { status: 401 });
}
export async function GET(req: Request) {
  const denied = await guard(req); if (denied) return denied;
  const s = platformStore();
  return NextResponse.json({
    keys: s.keys.map(publicKey),
    webhooks: s.webhookEndpoints.map((e) => ({ id: e.id, url: e.url, events: e.events, active: e.active })),
    deliveries: s.webhookDeliveries.slice(0, 20),
    audit: s.audit.slice(0, 30), auditChainValid: verifyAuditChain(s.audit),
    team: s.team, onDuty: onDutyAgents(s).map((m) => m.name),
    calls: s.calls.slice(0, 10), call: callConfig(),
    inventory: inventorySummary(s),
    suppliers: s.suppliers, purchases: s.purchases, expenses: s.expenses, places: s.places, stockLevels: s.stockLevels,
    products: s.products,
  });
}
export async function POST(req: Request) {
  const denied = await guard(req); if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = platformStore();
  const action = String(body.action ?? "");
  if (action === "create-key") {
    const mode = body.mode === "live" ? "live" : "test";
    const r = createApiKey(s, mode);
    return NextResponse.json("error" in r ? { error: r.error } : { key: r.plain, record: r.record, note: "Shown once. Stored hashed." }, { status: r.status });
  }
  if (action === "revoke-key") { const r = revokeApiKey(s, String(body.id ?? "")); return NextResponse.json(r, { status: r.status }); }
  if (action === "create-webhook") {
    const r = createWebhookEndpoint(s, String(body.url ?? ""), Array.isArray(body.events) ? body.events.map(String) : []);
    return NextResponse.json(r, { status: r.status });
  }
  if (action === "test-webhook") {
    const deliveries = emitWebhook(s, "test.ping", { test: true, note: "cbot test ping" });
    if (!deliveries.length) return NextResponse.json({ error: "No active endpoint subscribed to test.ping." }, { status: 400 });
    const payload = JSON.stringify({ event: "test.ping", test: true });
    const results = [];
    for (const d of deliveries) results.push(await deliverWebhook(s, d.id, payload));
    return NextResponse.json({ deliveries: results.map((r) => r.delivery), note: "Delivery env-gated; blocked = nothing sent." });
  }
  if (action === "toggle-duty") { const r = toggleOnDuty(s, String(body.id ?? "")); return NextResponse.json(r, { status: r.status }); }
  if (action === "start-call") { const r = await startCall(s, String(body.to ?? "")); return NextResponse.json(r, { status: r.status }); }
  if (action === "audit-note") { audit(s, "owner", "note", "dashboard", String(body.text ?? "note").slice(0, 200)); return NextResponse.json({ ok: true }); }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
