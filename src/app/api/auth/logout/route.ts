import { NextResponse } from 'next/server';

import { appConfig, isProduction } from '@/lib/config';
import { SESSION_COOKIE } from '@/server/auth';
import { endSession } from '@/server/session';

/**
 * Sign out.
 *
 * ── POST only, and why that is not pedantry ───────────────────────────────
 *
 * Ending a session is a state change, so it must not be reachable by GET. A
 * logout link behind a GET is ended by whatever fetches links without being
 * asked: Next's own prefetcher, a corporate mail scanner expanding URLs, a
 * browser preloading what it thinks you are about to click. Each of those
 * signs a customer out of a shop they were using. `GET` below answers 405
 * rather than relying on the framework's default, so the method contract is
 * stated in this file and a later edit has to argue with it.
 *
 * ── What a logout has to guarantee ────────────────────────────────────────
 *
 * Two things, in this order of importance:
 *
 *   1. The browser stops holding a usable session token.
 *   2. The token stops being usable at all, for anyone who copied it.
 *
 * `endSession()` does both — it stamps `revoked_at` on the row the cookie
 * hashes to, which `sessionFromToken` filters on, and then deletes the cookie.
 * But (1) must not depend on (2) succeeding. If the database is unreachable
 * the revoke throws, and the previous version of this route answered that by
 * redirecting back to `/account` with the cookie intact: the customer pressed
 * Sign out, was told nothing useful, and stayed signed in. So the cookie is
 * expired on the response here regardless of what the revoke did, and the
 * failure is logged for an operator rather than handed to the customer.
 *
 * The expiry is written explicitly rather than left to the `cookies()`
 * mutation inside `endSession()`, with the same name, path and `secure` flag
 * the session was issued with in `startSession`. A deletion that does not
 * match the original attributes is a deletion the browser ignores.
 *
 * ── Errors say nothing ────────────────────────────────────────────────────
 *
 * The log line carries a message, never the token or the session row. The
 * response carries neither — it is a redirect, identical whether the revoke
 * succeeded or not, because a customer can do nothing with the difference and
 * an attacker probing the endpoint should learn nothing from it.
 */

/** Reads and writes a session cookie. Never cached, never prerendered. */
export const dynamic = 'force-dynamic';

/** Where a signed-out visitor lands: the public shop front. */
const AFTER_LOGOUT = '/';

/**
 * The origin to build the redirect against.
 *
 * `appConfig().url` is the configured public origin, which is the right answer
 * when this deployment is reached through a proxy or serves its API to a
 * separate frontend — `request.url` would be the internal address in both
 * cases. It throws when `APP_URL` is unset, and a missing environment variable
 * must not be the reason somebody cannot sign out, so the request's own origin
 * is the fallback.
 */
function publicOrigin(request: Request): string {
  try {
    return appConfig().url;
  } catch {
    return new URL(request.url).origin;
  }
}

/**
 * Reject a submission that plainly came from another site.
 *
 * Belt and braces rather than the primary defence: the session cookie is
 * `SameSite=Lax`, so a cross-site POST does not carry it and `endSession()`
 * would find no token to revoke. This closes the remaining nuisance — an
 * attacker's page signing a customer out mid-checkout — without reading
 * `Origin`, which does not survive the frontend/backend split this repository
 * deploys into. A browser too old to send the header, and a same-site or
 * same-origin submission, are all allowed through.
 */
function crossSite(request: Request): boolean {
  return request.headers.get('sec-fetch-site') === 'cross-site';
}

export async function POST(request: Request): Promise<NextResponse> {
  if (crossSite(request)) {
    return NextResponse.json(
      { error: 'Sign out must be submitted from this site.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    await endSession();
  } catch (error) {
    // Logged, not surfaced, and deliberately not rethrown: the cookie below is
    // what signs this browser out, and it is cleared either way.
    console.error('[logout] session revoke failed', error instanceof Error ? error.message : 'unknown');
  }

  // 303, so the browser follows with GET. A 307 would repeat the POST at the
  // destination, which is not a route that accepts one.
  const response = NextResponse.redirect(new URL(AFTER_LOGOUT, publicOrigin(request)), 303);

  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });

  // A cached logout redirect would be served to the next visitor on a shared
  // connection, and a cached *page* behind it would still show the signed-in
  // view on the back button.
  response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  response.headers.set('Pragma', 'no-cache');

  return response;
}

/** See the note above: signing out by GET is a bug, not a convenience. */
export function GET(): NextResponse {
  return NextResponse.json(
    { error: 'Use POST to sign out.' },
    { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } },
  );
}
