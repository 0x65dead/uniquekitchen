import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

import { appConfig, googleOAuthConfig, isProduction, sessionSecret } from '@/lib/config';

const STATE_COOKIE = 'uk_google_state';
const STATE_TTL_SECONDS = 600;

function sign(value: string): string {
  return createHmac('sha256', sessionSecret()).update(value).digest('base64url');
}

function safeReturnPath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/account';
  }

  // Resolve against a fixed local origin so browser URL normalisation cannot
  // turn a path-looking string into an external redirect.
  try {
    const resolved = new URL(value, 'https://local.invalid');
    if (resolved.origin !== 'https://local.invalid') return '/account';
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return '/account';
  }
}

function verifyState(raw: string, signedCookie: string): boolean {
  const [nonce, signature, extra] = raw.split('.');
  const [cookieNonce, cookieSignature, cookieExtra] = signedCookie.split('.');
  if (!nonce || !signature || extra !== undefined || cookieExtra !== undefined) return false;
  if (!cookieNonce || !cookieSignature || nonce !== cookieNonce) return false;

  const expected = Buffer.from(sign(nonce));
  const actual = Buffer.from(signature);
  const cookieSig = Buffer.from(cookieSignature);
  if (
    actual.length !== expected.length ||
    cookieSig.length !== expected.length ||
    !timingSafeEqual(actual, expected) ||
    !timingSafeEqual(cookieSig, expected)
  ) {
    return false;
  }

  return true;
}

export async function GET(request: Request): Promise<NextResponse> {
  const cfg = googleOAuthConfig();
  if (!cfg.configured) {
    return NextResponse.redirect(new URL('/signin?google=unavailable', request.url));
  }

  const url = new URL(request.url);
  const next = safeReturnPath(url.searchParams.get('next'));
  const nonce = randomBytes(32).toString('base64url');
  const signature = sign(nonce);
  const state = `${nonce}.${signature}`;

  const store = await cookies();
  store.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax',
    path: '/api/auth/google',
    maxAge: STATE_TTL_SECONDS,
  });

  const redirectUri = `${appConfig().url}/api/auth/google/callback`;
  const oauthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  oauthUrl.searchParams.set('client_id', cfg.clientId!);
  oauthUrl.searchParams.set('redirect_uri', redirectUri);
  oauthUrl.searchParams.set('response_type', 'code');
  oauthUrl.searchParams.set('scope', 'openid email profile');
  oauthUrl.searchParams.set('state', `${state}|${Buffer.from(next).toString('base64url')}`);

  return NextResponse.redirect(oauthUrl);
}

export { STATE_COOKIE as GOOGLE_OAUTH_STATE_COOKIE };
export { safeReturnPath as safeGoogleReturnPath };
export { verifyState as verifyGoogleOAuthState };
