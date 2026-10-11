import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

import { appConfig, isProduction } from '@/lib/config';
import { safeGoogleReturnPath } from '@/lib/google-oauth-state';
import { isValidChallenge } from '@/server/mobile-auth';
import {
  MOBILE_HANDOFF_COOKIE,
  MOBILE_HANDOFF_TTL_SECONDS,
  signMobileHandoffCookie,
} from '@/lib/mobile-handoff-cookie';

/**
 * The Android app's entry point into Google sign-in.
 *
 * This is a wrapper, not a second implementation. It remembers one fact — that
 * this particular browser flow was started by the app, and the challenge it
 * must be bound to — and then hands off to the existing
 * `/api/auth/google/start`, which is unchanged. The whole OAuth exchange,
 * including state validation and account linking, keeps running exactly as it
 * does for a web visitor.
 *
 * The app opens this in a Custom Tab, so the cookie set here lands in the
 * system browser's jar alongside the OAuth state cookie that
 * `/api/auth/google/start` is about to set. That is the point: both halves of
 * the flow then live in the same jar and the existing callback works untouched.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const challenge = url.searchParams.get('challenge');

  // A malformed challenge means a malformed client, not a user error worth
  // explaining. Send it into the ordinary web flow, which still signs the
  // customer in — just in the browser, where they can see it happened.
  if (!isValidChallenge(challenge)) {
    return NextResponse.redirect(new URL('/api/auth/google/start', appConfig().url));
  }

  const next = safeGoogleReturnPath(url.searchParams.get('next'));

  const store = await cookies();
  store.set(MOBILE_HANDOFF_COOKIE, signMobileHandoffCookie(challenge, next), {
    httpOnly: true,
    secure: isProduction(),
    // Lax, not Strict: this cookie has to survive the top-level redirect back
    // from accounts.google.com, and Strict would withhold it on exactly that
    // navigation.
    sameSite: 'lax',
    // Scoped to the one route that reads it.
    path: '/auth/mobile-return',
    maxAge: MOBILE_HANDOFF_TTL_SECONDS,
  });

  // The return path is ours, not the caller's: the app's requested `next` is
  // carried inside the signed cookie instead, so a tampered query string
  // cannot send the browser somewhere else after a successful sign-in.
  const start = new URL('/api/auth/google/start', appConfig().url);
  start.searchParams.set('next', '/auth/mobile-return');
  return NextResponse.redirect(start);
}
