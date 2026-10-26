import { cookies } from 'next/headers';

import { googleOAuthConfig, isProduction } from '@/lib/config';
import { queryMaybe } from '@/lib/db';
import { apiError, apiOk, serialiseUser } from '@/server/mobile-api';
import { mergeGuestCart } from '@/server/cart';
import { clientContext, GUEST_CART_COOKIE, startSession } from '@/server/session';
import { hitRateLimit } from '@/server/rate-limit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type GoogleTokenInfo = {
  aud?: string;
  iss?: string;
  exp?: string;
  sub?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
};

function unauthorized() {
  return apiError('UNAUTHENTICATED', 'Google sign-in could not be verified.');
}

/**
 * Native Google Sign-In.
 *
 * Google verifies the ID token through its tokeninfo endpoint. The server then
 * independently checks issuer, expiry, audience and verified email before
 * looking up or creating a user. The Google client secret is never involved in
 * this native ID-token flow and remains server-only for the web OAuth flow.
 */
export async function POST(request: Request) {
  const cfg = googleOAuthConfig();
  if (!cfg.clientId) {
    return apiError('UNAVAILABLE', 'Google sign-in is not configured.');
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('BAD_REQUEST', 'A Google ID token is required.');
  }

  const idToken =
    typeof body === 'object' && body !== null && 'idToken' in body
      ? (body as { idToken?: unknown }).idToken
      : null;
  if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 10_000) {
    return apiError('BAD_REQUEST', 'A valid Google ID token is required.');
  }

  const context = await clientContext();
  const limit = await hitRateLimit('mobile_google_token', context.ipAddress ?? 'unknown', {
    limit: 10,
    windowSeconds: 300,
  });
  if (!limit.allowed) {
    return apiError('RATE_LIMITED', 'Too many attempts. Try again in a few minutes.');
  }

  let tokenInfo: GoogleTokenInfo;
  try {
    const response = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      { signal: AbortSignal.timeout(8_000), cache: 'no-store' },
    );
    if (!response.ok) return unauthorized();
    tokenInfo = (await response.json()) as GoogleTokenInfo;
  } catch {
    return apiError('UNAVAILABLE', 'Google verification is temporarily unavailable.');
  }

  const expiresAtSeconds = Number(tokenInfo.exp);
  if (
    tokenInfo.aud !== cfg.clientId ||
    (tokenInfo.iss !== 'accounts.google.com' && tokenInfo.iss !== 'https://accounts.google.com') ||
    !Number.isFinite(expiresAtSeconds) ||
    expiresAtSeconds * 1000 <= Date.now() ||
    !tokenInfo.sub ||
    !tokenInfo.email ||
    (tokenInfo.email_verified !== true && tokenInfo.email_verified !== 'true')
  ) {
    return unauthorized();
  }

  const email = tokenInfo.email.trim().toLowerCase();
  if (!email || email.length > 320) return unauthorized();

  // Match SessionUser's camelCase fields so the shared mobile serializer
  // receives the same shape as password sign-in.
  type GoogleUser = {
    id: string;
    email: string;
    fullName: string;
    phone: string | null;
    role: 'CUSTOMER' | 'STAFF' | 'ADMIN';
    emailVerifiedAt: Date | null;
    is_active: boolean;
  };

  try {
    let user = await queryMaybe<GoogleUser>(
      `SELECT id, email::text AS email, full_name AS "fullName", phone, role, email_verified_at AS "emailVerifiedAt", is_active
         FROM users WHERE email = $1`,
      [email],
    );

    if (user && !user.is_active) return unauthorized();

    if (!user) {
      user = await queryMaybe<GoogleUser>(
        `INSERT INTO users (email, full_name, email_verified_at, password_hash)
         VALUES ($1, $2, now(), NULL)
         ON CONFLICT (email) DO NOTHING
         RETURNING id, email::text AS email, full_name AS "fullName", phone, role, email_verified_at AS "emailVerifiedAt", is_active`,
        [email, (tokenInfo.name ?? email.split('@')[0] ?? 'Customer').slice(0, 180)],
      );

      // Another first-time Google sign-in may have created the same account.
      if (!user) {
        user = await queryMaybe<GoogleUser>(
          `SELECT id, email::text AS email, full_name AS "fullName", phone, role, email_verified_at AS "emailVerifiedAt", is_active
             FROM users WHERE email = $1`,
          [email],
        );
      }
    }

    if (!user || !user.is_active) return unauthorized();

    const expiresAt = await startSession(user.id, user.role, context, isProduction());
    const store = await cookies();
    const guestCart = store.get(GUEST_CART_COOKIE)?.value ?? null;
    await mergeGuestCart(user.id, guestCart);

    // Map the stored database row to the shared session-user contract.
    const sessionUser = {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      phone: user.phone,
      role: user.role,
      emailVerifiedAt: user.email_verified_at,
    };

    // Same response envelope and user payload as /api/mobile/v1/auth/sign-in.
    return apiOk({
      user: serialiseUser(sessionUser),
      expiresAt: expiresAt.toISOString(),
    });
  } catch (error) {
    console.error('[mobile-google-token]', error instanceof Error ? error.message : 'unknown');
    return apiError('UNAVAILABLE', 'Google sign-in is temporarily unavailable.');
  }
}
