import { NextResponse } from "next/server";
import { getMetaConfig, metaHealth } from "@/lib/meta";

export const dynamic = "force-dynamic";

/** Channel health: presence booleans only, never secret values. */
export async function GET() {
  return NextResponse.json({ channel: "messenger", ...metaHealth(getMetaConfig()) });
}
