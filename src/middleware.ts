import { NextResponse, type NextRequest } from "next/server";

/**
 * When a database is connected, /dashboard needs a session cookie
 * (presence check here; APIs verify the session + role in the DB).
 * Demo mode (no DATABASE_URL) stays open and labelled demo.
 */
export function middleware(req: NextRequest) {
  if (!process.env.DATABASE_URL) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/dashboard") && !req.cookies.get("cbot_session")?.value) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}
export const config = { matcher: ["/dashboard/:path*"] };
