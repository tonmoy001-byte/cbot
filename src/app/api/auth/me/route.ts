import { NextResponse } from "next/server";
import { sessionUser } from "@/lib/repo";
import { sessionTokenFromCookie } from "@/lib/auth";
import { databaseConfigured } from "@/lib/db";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  if (!databaseConfigured())
    return NextResponse.json({ mode: "not_configured", user: null, note: "Database is not connected yet." }, { status: 503 });
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie")));
  return NextResponse.json({ mode: "database", user }, { status: user ? 200 : 401 });
}
