import { NextResponse } from "next/server";
import { acceptInvite, registerInvite, type InviteStore } from "@/lib/complete";
export const dynamic = "force-dynamic";
// Demo invite registry (in-memory until DB phase): only token hashes are kept,
// the plain token is returned once at creation and never stored or logged.
const g = globalThis as unknown as { __cbotInvites?: InviteStore };
const store = () => (g.__cbotInvites ??= []);

/** Create an invite (owner action in demo). Token shown once in this response. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.action === "create") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const group = String(body.group ?? "support").slice(0, 60);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return NextResponse.json({ error: "valid email required" }, { status: 400 });
    const r = registerInvite(store(), email, group);
    g.__cbotInvites = r.store;
    return NextResponse.json({ email, group, token: r.token, delivery: r.delivery,
      note: "Token shown once — share it securely. Email delivery is gated; nothing was emailed." }, { status: 201 });
  }
  // Default: accept an invite token (single use, expiry enforced).
  const token = String(body.token ?? "");
  if (!token) return NextResponse.json({ error: "token required" }, { status: 400 });
  const r = acceptInvite(store(), token);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  g.__cbotInvites = r.store;
  return NextResponse.json({ ok: true, email: r.email, group: r.group,
    note: "Invite accepted in demo store. Member account/password creation needs the auth+DB phase — not faked here." });
}
