/**
 * Small server guards for public routes: client IP, body-size cap and a
 * fixed-window rate limit. In-memory per serverless instance (documented):
 * it stops casual abuse/brute force today; move to DB/Upstash when traffic
 * needs a shared limit across instances.
 */
export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip")?.trim() || "unknown";
}

type Bucket = { windowStart: number; count: number };
const buckets = new Map<string, Bucket>();
export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()):
  { allowed: boolean; remaining: number; retryAfterSec: number } {
  const cur = buckets.get(key);
  if (!cur || now - cur.windowStart >= windowMs) {
    buckets.set(key, { windowStart: now, count: 1 });
    if (buckets.size > 10_000) { // bound memory: drop oldest windows
      for (const [k, v] of buckets) if (now - v.windowStart >= windowMs) buckets.delete(k);
    }
    return { allowed: true, remaining: limit - 1, retryAfterSec: 0 };
  }
  cur.count += 1;
  const allowed = cur.count <= limit;
  return {
    allowed, remaining: Math.max(0, limit - cur.count),
    retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((cur.windowStart + windowMs - now) / 1000)),
  };
}
export const resetRateLimits = () => buckets.clear();

/** Parse JSON with a hard size cap. Returns null on invalid/oversized body. */
export async function readJson(req: Request, maxBytes = 64_000): Promise<Record<string, unknown> | null> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) return null;
  const text = await req.text().catch(() => "");
  if (text.length > maxBytes) return null;
  try {
    const parsed = JSON.parse(text || "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}
