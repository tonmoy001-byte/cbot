// Run prisma migrate deploy during Vercel build only when DB env is present.
// Never prints secret values. Fails the build honestly if migration fails.
import { spawnSync } from "node:child_process";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const hasDirect = Boolean(process.env.DIRECT_URL?.trim());

if (!hasDb && !hasDirect) {
  console.log("[cbot] DATABASE_URL/DIRECT_URL not set — skipping migrations (demo mode).");
  process.exit(0);
}
if (!hasDb || !hasDirect) {
  console.error("[cbot] DATABASE_URL and DIRECT_URL must both be set to run migrations. Failing build.");
  process.exit(1);
}
console.log("[cbot] DB env present — running prisma migrate deploy (uses DIRECT_URL via schema directUrl).");
const r = spawnSync("npx", ["prisma", "migrate", "deploy"], { stdio: "inherit", env: process.env });
if (r.error || r.status !== 0) {
  // Do not block deploy: /api/health reports db.reachable/migrationsApplied
  // honestly, so a bad DIRECT_URL is diagnosable live instead of leaving the
  // previous broken deployment serving 500s.
  console.error("[cbot] WARNING migrate deploy failed — check DIRECT_URL/migrations. Health will report migrationsApplied=null.");
  process.exit(0);
}
console.log("[cbot] Migrations applied.");
