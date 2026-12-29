import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hashPassword, verifyPassword, newSessionToken, hashSessionToken, sessionTokenFromCookie, roleAtLeast, slugify, validPassword } from "../src/lib/auth";
import { encryptSecret, decryptSecret, encryptionConfigured } from "../src/lib/crypto";
import { databaseConfigured, dbHealth } from "../src/lib/db";

test("bcrypt password hash verifies, wrong fails, plaintext not in hash", async () => {
  const hash = await hashPassword("correct horse battery");
  assert.ok(hash.startsWith("$2"));
  assert.ok(!hash.includes("correct"));
  assert.equal(await verifyPassword("correct horse battery", hash), true);
  assert.equal(await verifyPassword("wrong password", hash), false);
  assert.equal(await verifyPassword("x", null), false);
  assert.equal(validPassword("short"), false);
});

test("session token opaque, only hash stored, cookie parse", () => {
  const s = newSessionToken();
  assert.equal(hashSessionToken(s.token), s.tokenHash);
  assert.notEqual(s.token, s.tokenHash);
  assert.equal(sessionTokenFromCookie(`a=1; cbot_session=${s.token}; b=2`), s.token);
  assert.equal(sessionTokenFromCookie("a=1"), null);
  assert.ok(s.expiresAt.getTime() > Date.now());
});

test("RBAC rank + slugify", () => {
  assert.equal(roleAtLeast("OWNER", "ADMIN"), true);
  assert.equal(roleAtLeast("AGENT", "ADMIN"), false);
  assert.equal(roleAtLeast(null, "VIEWER"), false);
  assert.equal(slugify("Cyber Cove Shop!"), "cyber-cove-shop");
});

test("channel token AES-256-GCM roundtrip, fail closed without key", () => {
  const env = { CHANNEL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") };
  const stored = encryptSecret("page-token-value", env)!;
  assert.ok(stored.startsWith("v1."));
  assert.ok(!stored.includes("page-token"));
  assert.equal(decryptSecret(stored, env), "page-token-value");
  assert.equal(encryptSecret("x", {}), null);
  assert.equal(decryptSecret(stored, {}), null);
  assert.equal(encryptionConfigured({ CHANNEL_ENCRYPTION_KEY: "too-short" }), false);
  assert.equal(decryptSecret(stored.slice(0, -4) + "AAAA", env), null);
});

test("database gate: demo without DATABASE_URL", () => {
  assert.equal(databaseConfigured({}), false);
  assert.equal(dbHealth({}).mode, "not_configured");
  assert.equal(dbHealth({ DATABASE_URL: "postgresql://x" }).mode, "database");
});

test("schema + migration cover auth/workspace/channel/order/ledger/api/webhook", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const sql = readFileSync("prisma/migrations/20261228000000_init/migration.sql", "utf8");
  for (const m of ["User", "Session", "Workspace", "Membership", "Product", "Conversation", "Message", "Order", "CreditLedger", "Channel", "ApiKey", "WebhookEndpoint"])
    assert.ok(schema.includes(`model ${m} `) && sql.includes(`CREATE TABLE "${m}"`), m);
  assert.ok(schema.includes("passwordHash"));
  assert.ok(schema.includes("tokenEncrypted"));
  assert.ok(sql.includes("FOREIGN KEY"));
});
