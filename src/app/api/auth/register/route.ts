import { NextResponse } from "next/server";
import { registerOwner } from "@/lib/repo";
import { sessionCookie } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = await registerOwner({
    email: String(b.email ?? ""), password: String(b.password ?? ""),
    name: String(b.name ?? ""), shopName: String(b.shopName ?? ""),
  });
  if (!("session" in r) || !r.session)
    return NextResponse.json({ mode: r.mode, error: r.error }, { status: r.mode === "demo" ? 503 : 400 });
  const res = NextResponse.json({ mode: r.mode, workspaceSlug: r.workspaceSlug });
  res.headers.set("Set-Cookie", sessionCookie(r.session.token, r.session.expiresAt));
  return res;
}
