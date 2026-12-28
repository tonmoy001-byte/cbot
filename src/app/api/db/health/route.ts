import { NextResponse } from "next/server";
import { dbHealth, prisma } from "@/lib/db";
export const dynamic = "force-dynamic";
export async function GET() {
  const health = dbHealth();
  let reachable: boolean | null = null;
  const db = prisma();
  if (db) { try { await db.$queryRaw`SELECT 1`; reachable = true; } catch { reachable = false; } }
  return NextResponse.json({ ...health, reachable });
}
