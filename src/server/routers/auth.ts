import { router, publicProcedure } from '../trpc';
import {
  sendOtpSchema,
  ownerSignupSchema,
  ownerLoginSchema,
} from '@/lib/validators';
import { sendAdminOtp, verifyAdminOtp } from '@/lib/services/sms';
import { signAdminToken } from '@/lib/auth/admin-session';
import { rateLimit } from '@/lib/rate-limit';
import { db } from '@/lib/db';
import { owners, user } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { TRPCError } from '@trpc/server';

export const authRouter = router({
  /**
   * Public Mutation: Request SMS OTP to the super-admin number
   */
  sendOtp: publicProcedure
    .input(sendOtpSchema)
    .mutation(async ({ ctx }) => {
      // Always sends to the configured owner number (client-supplied phone is ignored)
      const ip = ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
      if (!rateLimit(`send-otp:${ip}`, 3, 10 * 60 * 1000)) {
        throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Too many OTP requests. Try later.' });
      }
      const result = await sendAdminOtp();
      // Never return the OTP to the browser
      return { success: result.success, message: result.message };
    }),

  /**
   * Public Mutation: Owner login. Verifies email + password and issues a signed 12h token.
   */
  ownerLogin: publicProcedure
    .input(ownerLoginSchema)
    .mutation(async ({ ctx, input }) => {
      const email = input.email.toLowerCase().trim();
      const ip = ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
      if (!rateLimit(`owner-login:${email}:${ip}`, 5, 15 * 60 * 1000)) {
        throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Try again in 15 minutes.' });
      }

      const [owner] = await db
        .select()
        .from(owners)
        .where(eq(owners.email, email))
        .limit(1);

      // Compare against a dummy hash when the email is unknown, so timing doesn't reveal valid emails
      const hash = owner?.passwordHash ?? '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidin';
      const ok = await bcrypt.compare(input.password, hash);
      if (!owner || !ok) {
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Invalid email or password.' });
      }

      return { token: signAdminToken(email), email };
    }),

  /**
   * Public Mutation: Owner signup with SMS OTP verification
   */
  ownerSignup: publicProcedure
    .input(ownerSignupSchema)
    .mutation(async ({ input }) => {
      const isOtpValid = verifyAdminOtp(input.otp);
      if (!isOtpValid) {
        throw new TRPCError({
          code: 'UNAUTHORIZED',
          message: 'Invalid or expired OTP code.',
        });
      }

      const cleanEmail = input.email.toLowerCase().trim();

      const existing = await db
        .select({ id: owners.id })
        .from(owners)
        .where(eq(owners.email, cleanEmail))
        .limit(1);

      if (existing.length > 0) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'An owner with this email already exists.',
        });
      }

      const passwordHash = await bcrypt.hash(input.password, 10);

      await db.insert(owners).values({
        email: cleanEmail,
        passwordHash,
      });

      const userId = crypto.randomUUID();
      await db
        .insert(user)
        .values({
          id: userId,
          name: cleanEmail.split('@')[0],
          email: cleanEmail,
          emailVerified: true,
          role: 'admin',
        })
        .onConflictDoNothing();

      return {
        success: true,
        message: 'Owner registered successfully. You can now log in.',
      };
    }),

  /**
   * Public Query: Get current authenticated session info
   */
  getSession: publicProcedure.query(({ ctx }) => {
    return {
      user: ctx.user,
      isAdmin: ctx.isAdmin,
    };
  }),
});
