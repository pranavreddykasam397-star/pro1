import { auth } from '@/lib/auth/auth';
import { db } from '@/lib/db';
import { verifyAdminToken } from '@/lib/auth/admin-session';
import { type FetchCreateContextFnOptions } from '@trpc/server/adapters/fetch';

export async function createContext(opts?: FetchCreateContextFnOptions) {
  const req = opts?.req;
  const headers = req ? new Headers(req.headers) : new Headers();

  // 1. Better Auth session (cookie based)
  let session = null;
  try {
    session = await auth.api.getSession({ headers });
  } catch {
    session = null;
  }

  // 2. Signed, expiring owner token issued by auth.ownerLogin
  const adminEmail = verifyAdminToken(headers.get('x-admin-token'));

  const isAdmin = Boolean(session?.user?.role === 'admin' || adminEmail);

  return {
    db,
    req,
    headers,
    session,
    isAdmin,
    user: session?.user || null,
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
