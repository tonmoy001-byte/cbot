import { NextResponse } from "next/server";
import { login } from "@/lib/repo";
import { sessionCookie } from "@/lib/auth";
import { clientIp, rateLimit, readJson } from "@/lib/http-guard";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const b = await readJson(req, 16_000);
  if (!b) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const email = String(b.email ?? "").trim().toLowerCase().slice(0, 200);
  const rl = rateLimit(`login:${clientIp(req)}:${email}`, 10, 15 * 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "too_many_attempts", detail: "Wait before trying again." },
    { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  const r = await login({ email, password: String(b.password ?? "") }).catch(() => null);
  if (!r) return NextResponse.json({ error: "login_failed", detail: "Database unavailable. Try again later." }, { status: 503 });
  if (!("session" in r) || !r.session)
    return NextResponse.json({ mode: r.mode, error: r.error }, { status: r.mode === "not_configured" ? 503 : 401 });
  const res = NextResponse.json({ mode: r.mode, ok: true });
  res.headers.set("Set-Cookie", sessionCookie(r.session.token, r.session.expiresAt));
  return res;
}
