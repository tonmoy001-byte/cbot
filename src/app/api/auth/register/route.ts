import { NextResponse } from "next/server";
import { registerOwner } from "@/lib/repo";
import { sessionCookie } from "@/lib/auth";
import { clientIp, rateLimit, readJson } from "@/lib/http-guard";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const b = await readJson(req, 16_000);
  if (!b) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const rl = rateLimit(`register:${clientIp(req)}`, 5, 60 * 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "too_many_attempts" },
    { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  const r = await registerOwner({
    email: String(b.email ?? ""), password: String(b.password ?? ""),
    name: String(b.name ?? ""), shopName: String(b.shopName ?? ""),
  }).catch(() => null);
  if (!r) return NextResponse.json({ error: "register_failed", detail: "Database unavailable. Try again later." }, { status: 503 });
  if (!("session" in r) || !r.session)
    return NextResponse.json({ mode: r.mode, error: r.error }, { status: r.mode === "not_configured" ? 503 : 400 });
  const res = NextResponse.json({ mode: r.mode, workspaceSlug: r.workspaceSlug });
  res.headers.set("Set-Cookie", sessionCookie(r.session.token, r.session.expiresAt));
  return res;
}
