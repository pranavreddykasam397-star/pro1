import * as crypto from 'crypto';

const TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

function getSecret(): string {
  const s = process.env.ADMIN_SESSION_SECRET || process.env.BETTER_AUTH_SECRET;
  if (!s || s.length < 16) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('ADMIN_SESSION_SECRET (or BETTER_AUTH_SECRET) must be set to 16+ characters.');
    }
    return 'dev-only-insecure-secret-do-not-use-in-production';
  }
  return s;
}

/** Create a signed, expiring admin session token: adm_<base64url payload>.<hmac> */
export function signAdminToken(email: string): string {
  const payload = JSON.stringify({ e: email, x: Date.now() + TTL_MS });
  const encoded = Buffer.from(payload).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(encoded).digest('hex');
  return `adm_${encoded}.${sig}`;
}

/** Returns the admin email if the token is valid and unexpired, otherwise null. Fails closed. */
export function verifyAdminToken(token: string | null | undefined): string | null {
  try {
    if (!token || !token.startsWith('adm_')) return null;
    const [encoded, sig] = token.slice(4).split('.');
    if (!encoded || !sig) return null;
    const expected = crypto.createHmac('sha256', getSecret()).update(encoded).digest('hex');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const { e, x } = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'));
    if (typeof x !== 'number' || Date.now() > x) return null;
    return typeof e === 'string' ? e : null;
  } catch {
    return null;
  }
}
