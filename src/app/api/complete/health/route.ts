import { NextResponse } from "next/server";
import { credentialPlugs } from "@/lib/complete";
export const dynamic = "force-dynamic";
/** Credential plugs only: names + configured yes/no. Never values. */
export function GET(){return NextResponse.json({plugs:credentialPlugs(),note:"gated = nothing sent/paid/called"});}
