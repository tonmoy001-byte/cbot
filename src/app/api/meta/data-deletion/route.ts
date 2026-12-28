import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Meta data-deletion callback placeholder — honest, not fake.
 * Real signed_request verification + deletion needs the Meta app secret,
 * a database and stored user records, none of which exist yet.
 * Until then this returns not_configured instead of pretending deletion ran.
 */
export async function POST() {
  return NextResponse.json(
    { error: "not_configured", detail: "Data deletion callback not live yet: Meta app + database pending. No user data is stored server-side in this phase." },
    { status: 503 },
  );
}
export async function GET() {
  return NextResponse.json({ status: "not_configured", instructions: "/data-deletion" });
}
