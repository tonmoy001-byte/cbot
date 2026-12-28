import { NextResponse } from "next/server";
import { openApiSpec } from "@/lib/platform";
export const dynamic = "force-dynamic";
export function GET() { return NextResponse.json(openApiSpec); }
