import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

import { appConfig, isProduction } from '@/lib/config';
import { claimHandoff } from '@/server/mobile-auth';
import { GUEST_CART_COOKIE, clientContext, startSession } from '@/server/session';
import { hitRateLimit } from '@/server/rate-limit';
import { mergeGuestCart } from '@/server/cart';

/**
 * Spend a handoff token and start a session in the caller's cookie jar.
 *
 * The app loads this inside its own WebView, which is the entire point: the
 * `Set-Cookie` that `startSession` writes lands where the app can use it. The
 * customer was already authenticated in the browser; this moves that fact, once,
 * into the app.
 *
 * It is a GET because it is reached by a navigation the app performs, not by a
 * form. That is normally a reason for care — GETs are replayable and get logged
 * — and both are handled: the token is single-use at the database level, and
 * the response redirects immediately so the URL carrying it is replaced in
 * history rather than left on screen.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function failed(): NextResponse {
  // One outcome for every failure. An unknown token, an expired one, one
  // already spent and a wrong verifier are indistinguishable from here: saying
  // which would help someone guess the other half.
  return NextResponse.redirect(new URL('/signin?google=failed', appConfig().url));
}

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const token = url.searchParams.get('token') ?? '';
  const verifier = url.searchParams.get('verifier') ?? '';

  const context = await clientContext();

  // Rate limited on the caller address, because this endpoint turns a guess
  // into a session. The real protection is 256 bits of token plus the verifier
  // binding; this just stops anyone making a volume attempt of it.
  const limit = await hitRateLimit('mobile_auth_claim', context.ipAddress ?? 'unknown', {
    limit: 10,
    windowSeconds: 300,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many attempts. Try signing in again in a few minutes.' },
      { status: 429 },
    );
  }

  const claimed = await claimHandoff(token, verifier);
  if (!claimed) return failed();

  // Read the guest cart before starting the session: a basket built in the app
  // before signing in belongs to the same person, and the web flows extend the
  // same courtesy.
  const store = await cookies();
  const guestCartToken = store.get(GUEST_CART_COOKIE)?.value ?? null;

  await startSession(claimed.userId, claimed.role, context, isProduction());
  await mergeGuestCart(claimed.userId, guestCartToken);

  return NextResponse.redirect(new URL(claimed.nextPath, appConfig().url));
}
