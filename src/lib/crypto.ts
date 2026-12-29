import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encrypted-at-rest secrets (channel Page tokens, webhook signing secrets).
 * AES-256-GCM with CHANNEL_ENCRYPTION_KEY env: 32 bytes, base64 or hex.
 * Format: v1.<iv>.<authTag>.<ciphertext> (base64url parts).
 * No key => encrypt/decrypt return null (fail closed, never store plaintext).
 */
export function encryptionKey(env: Record<string, string | undefined> = process.env): Buffer | null {
  const raw = env.CHANNEL_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  const buf = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  return buf.length === 32 ? buf : null;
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
