import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";

/**
 * Phase 9 real auth primitives.
 * - Passwords: bcrypt hash only, never stored/logged in plaintext.
 * - Sessions: opaque random token in an httpOnly cookie; DB stores SHA-256.
 * - Demo mode (no DATABASE_URL) never uses these for real credentials.
 */
export const SESSION_COOKIE = "cbot_session";
export const SESSION_DAYS = 30;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
export const validPassword = (pw: string) => typeof pw === "string" && pw.length >= 10 && pw.length <= 200;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}
export async function verifyPassword(password: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash) return false;
  try { return await bcrypt.compare(password, hash); } catch { return false; }
}

export const hashSessionToken = (token: string) =>
  createHash("sha256").update(token, "utf8").digest("hex");

export function newSessionToken(): { token: string; tokenHash: string; expiresAt: Date } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + SESSION_DAYS * 86400_000) };
}

export function sessionCookie(token: string, expiresAt: Date): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure}`;
}
export const clearSessionCookie = () =>
  `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

export function sessionTokenFromCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === SESSION_COOKIE && rest.length) return rest.join("=");
  }
  return null;
}

export type Role = "OWNER" | "ADMIN" | "AGENT" | "VIEWER";
const RANK: Record<Role, number> = { VIEWER: 1, AGENT: 2, ADMIN: 3, OWNER: 4 };
export const roleAtLeast = (role: Role | null | undefined, min: Role) =>
  Boolean(role && RANK[role] >= RANK[min]);

/** Constant-time compare for hashes/tokens of equal length. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const slugify = (name: string) =>
  name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "shop";
