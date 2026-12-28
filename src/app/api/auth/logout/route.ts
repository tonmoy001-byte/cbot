import { NextResponse } from "next/server";
import { logout } from "@/lib/repo";
import { clearSessionCookie, sessionTokenFromCookie } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  await logout(sessionTokenFromCookie(req.headers.get("cookie")));
  const res = NextResponse.json({ ok: true });
  res.headers.set("Set-Cookie", clearSessionCookie());
  return res;
}
