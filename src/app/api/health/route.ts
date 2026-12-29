import { NextResponse } from "next/server";
import { dbHealth, prisma } from "@/lib/db";
import { getMetaConfig, metaHealth } from "@/lib/meta";
import { oauthConfigMissing } from "@/lib/meta-oauth";
import { getModelConfig, modelHealth } from "@/lib/model";
import { credentialPlugs } from "@/lib/complete";
export const dynamic = "force-dynamic";
/** Aggregate live health: booleans only, never secret values. */
export async function GET() {
  let dbReachable: boolean | null = null;
  let migrationsApplied: number | null = null;
  try {
    const db = prisma();
    if (db) {
      try {
        const rows = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
        dbReachable = true;
        migrationsApplied = Number(rows[0]?.count ?? 0);
      } catch { dbReachable = dbReachable ?? false; }
    }
  } catch { dbReachable = false; }
  const plugs = credentialPlugs();
  return NextResponse.json({
    ok: true, service: "cbot",
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? null,
    mode: dbHealth().mode,
    db: { ...dbHealth(), reachable: dbReachable, migrationsApplied },
    meta: { ...metaHealth(getMetaConfig()),
      facebookConnectConfigured: oauthConfigMissing().length === 0,
      facebookConnectMissing: oauthConfigMissing() },
    model: modelHealth(getModelConfig()),
    plugs: plugs.map((p) => ({ id: p.id, configured: p.configured, env: p.env })),
    readyForLiveCustomers: Boolean(dbReachable && plugs.find((p) => p.id === "model")?.configured && plugs.find((p) => p.id === "meta")?.configured),
    note: "readyForLiveCustomers needs DB reachable + model + Meta. Payment/courier/WhatsApp are later plugs.",
  });
}
