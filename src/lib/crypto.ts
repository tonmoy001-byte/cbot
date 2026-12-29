import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Encrypted-at-rest secrets (channel Page tokens, webhook signing secrets).
 * AES-256-GCM with CHANNEL_ENCRYPTION_KEY env.
 * Accepted existing key formats (no new secret needed):
 * - 64-char hex or base64/base64url decoding to exactly 32 bytes: used as-is.
 * - Any other strong generated secret of >= 32 characters: SHA-256 derived.
 *   (Such a key previously failed the config gate and encrypted nothing,
 *   so deriving cannot break stored data.)
 * Short/empty key => null (fail closed, never store plaintext).
 * Format: v1.<iv>.<authTag>.<ciphertext> (base64url parts).
 */
export function encryptionKey(env: Record<string, string | undefined> = process.env): Buffer | null {
  let raw = env.CHANNEL_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  if (raw.length >= 2 && ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))))
    raw = raw.slice(1, -1).trim();
  if (!raw) return null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  if (/^[A-Za-z0-9+/=_-]+$/.test(raw)) {
    const buf = Buffer.from(raw, "base64");
    if (buf.length === 32) return buf;
  }
  return raw.length >= 32 ? createHash("sha256").update(raw, "utf8").digest() : null;
}
export const encryptionConfigured = (env?: Record<string, string | undefined>) => encryptionKey(env) !== null;

export function encryptSecret(plain: string, env?: Record<string, string | undefined>): string | null {
  const key = encryptionKey(env);
  if (!key || !plain) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptSecret(stored: string | null | undefined, env?: Record<string, string | undefined>): string | null {
  const key = encryptionKey(env);
  if (!key || !stored) return null;
  const parts = stored.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64url"));
    decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(parts[3], "base64url")), decipher.final()]).toString("utf8");
  } catch { return null; }
}
