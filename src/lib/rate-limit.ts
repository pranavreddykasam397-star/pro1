/**
 * Minimal in-memory rate limiter (per server instance).
 * Good enough to stop casual brute force; on serverless (Vercel) use a shared store
 * such as Upstash Redis for a hard guarantee.
 */
const hits = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const rec = hits.get(key);
  if (!rec || now > rec.resetAt) {
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  rec.count += 1;
  return rec.count <= max;
}
