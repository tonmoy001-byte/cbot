import { NextResponse } from "next/server";
import { getSurfacesConfig, surfacesHealth, widgetVoiceStatus, WIDGET_DAILY_LIMIT } from "@/lib/surfaces";

export const dynamic = "force-dynamic";

/** Presence booleans only, never secret values. */
export async function GET() {
  return NextResponse.json({
    ...surfacesHealth(getSurfacesConfig()),
    widget: { dailyLimitPerVisitor: WIDGET_DAILY_LIMIT, voice: widgetVoiceStatus() },
    shop: { status: "demo", payment: "COD only — online payment gated (Phase 5)" },
  });
}
