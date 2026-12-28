import { NextResponse } from "next/server";
import { login } from "@/lib/repo";
import { sessionCookie } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = await login({ email: String(b.email ?? ""), password: String(b.password ?? "") });
  if (!("session" in r) || !r.session)
    return NextResponse.json({ mode: r.mode, error: r.error }, { status: r.mode === "demo" ? 503 : 401 });
  const res = NextResponse.json({ mode: r.mode, ok: true });
  res.headers.set("Set-Cookie", sessionCookie(r.session.token, r.session.expiresAt));
  return res;
}
