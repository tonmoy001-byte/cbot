import { NextResponse, type NextRequest } from "next/server";

/** Dashboard always needs a session cookie (APIs/pages verify it in DB). */
export function middleware(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith("/dashboard") && !req.cookies.get("cbot_session")?.value) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}
export const config = { matcher: ["/dashboard/:path*"] };
