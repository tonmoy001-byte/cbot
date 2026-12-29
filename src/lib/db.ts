import { PrismaClient } from "@prisma/client";

/**
 * Database gate. DATABASE_URL absent => demo mode: every repository call
 * returns null/demo and the UI stays labelled demo. Nothing is faked —
 * real auth/persistence only run when the owner connects PostgreSQL.
 */
export const databaseConfigured = (env: Record<string, string | undefined> = process.env) =>
  Boolean(env.DATABASE_URL?.trim());

export const dbHealth = (env: Record<string, string | undefined> = process.env) => ({
  configured: databaseConfigured(env),
  directUrlSet: Boolean(env.DIRECT_URL?.trim()),
  channelEncryptionKeySet: Boolean(env.CHANNEL_ENCRYPTION_KEY?.trim()),
  mode: databaseConfigured(env) ? "database" : "not_configured",
  note: databaseConfigured(env)
    ? "PostgreSQL configured; real auth + persistence active after migrations."
    : "No DATABASE_URL — database not connected, accounts unavailable.",
});

const g = globalThis as unknown as { __cbotPrisma?: PrismaClient };
export function prisma(): PrismaClient | null {
  if (!databaseConfigured()) return null;
  g.__cbotPrisma ??= new PrismaClient();
  return g.__cbotPrisma;
}
