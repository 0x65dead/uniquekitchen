import { createHmac, timingSafeEqual } from 'node:crypto';

import { sessionSecret } from '@/lib/config';

export const GOOGLE_OAUTH_STATE_COOKIE = 'uk_google_state';
export const GOOGLE_OAUTH_STATE_TTL_SECONDS = 600;

export function signGoogleOAuthState(value: string): string {
  return createHmac('sha256', sessionSecret()).update(value).digest('base64url');
}

export function safeGoogleReturnPath(value: string | null): string {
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

export function verifyGoogleOAuthState(raw: string, signedCookie: string): boolean {
  const [nonce, signature, extra] = raw.split('.');
  const [cookieNonce, cookieSignature, cookieExtra] = signedCookie.split('.');
  if (!nonce || !signature || extra !== undefined || cookieExtra !== undefined) return false;
  if (!cookieNonce || !cookieSignature || nonce !== cookieNonce) return false;

  const expected = Buffer.from(signGoogleOAuthState(nonce));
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
