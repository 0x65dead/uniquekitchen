import { isProduction } from '@/lib/config';
import { phoneLoginVerifySchema } from '@/lib/validation';
import { apiError, apiOk, firstIssueMessage, readJson, serialiseUser } from '@/server/mobile-api';
import { verifyLoginCode } from '@/server/phone-otp';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Trade a login code for a session.
 *
 * On success this returns exactly what `POST /auth/sign-in` returns — the
 * same `serialiseUser` body, the same `expiresAt`, and the same `uk_session`
 * cookie, because `verifyLoginCode` ends in the same `startSession` call.
 * No phone-login token is minted and no second session mechanism exists.
 *
 * Wrong code, expired code, a code killed by too many guesses and a number
 * with no code outstanding all return the identical UNAUTHENTICATED answer —
 * see the note at the top of `src/server/phone-otp.ts`.
 */
export async function POST(request: Request) {
  const parsed = await readJson(request, phoneLoginVerifySchema);
  if (!parsed.ok) {
    return apiError(
      'BAD_REQUEST',
      firstIssueMessage(parsed.errors, 'Enter the 6-digit code we sent you.'),
      parsed.errors,
    );
  }

  const result = await verifyLoginCode({
    phone: parsed.data.phone,
    code: parsed.data.code,
    // Secure cookies in production; a plain-HTTP dev server would drop them.
    secure: isProduction(),
  });

  if (!result.ok) {
    return apiError(result.reason === 'rate-limited' ? 'RATE_LIMITED' : 'UNAUTHENTICATED', result.message);
  }

  return apiOk({
    user: serialiseUser(result.user),
    expiresAt: result.expiresAt.toISOString(),
  });
}
