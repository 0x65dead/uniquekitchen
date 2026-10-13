import { isProduction } from '@/lib/config';
import { loginSchema } from '@/lib/validation';
import { signIn } from '@/server/signin';
import { apiError, apiOk, firstIssueMessage, readJson, serialiseUser } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Sign in, and set the same `uk_session` cookie the website uses.
 *
 * The app holds that cookie in an app-private `CookieJar` instead of a WebView
 * store. No bearer token is minted and no second session mechanism exists:
 * `signIn` → `startSession` is the one place a session is created, which keeps
 * expiry, revocation and the staff TTL identical across both clients.
 *
 * Wrong password, unknown account, deactivated account and an OAuth-only
 * account all return the same message and take the same amount of time — see
 * the note at the top of `src/server/signin.ts`. This handler adds nothing to
 * that answer, and in particular does not report *which* of them happened.
 *
 * Rate limiting is `signIn`'s own, on both email and IP, so the app gets the
 * same five-per-fifteen-minutes ceiling as a browser.
 */
export async function POST(request: Request) {
  const parsed = await readJson(request, loginSchema);
  if (!parsed.ok) {
    return apiError(
      'BAD_REQUEST',
      firstIssueMessage(parsed.errors, 'Enter your email and password.'),
      parsed.errors,
    );
  }

  const result = await signIn({
    email: parsed.data.email,
    password: parsed.data.password,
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
