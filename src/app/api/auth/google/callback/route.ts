import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

import { appConfig, googleOAuthConfig, isProduction } from '@/lib/config';
import { queryMaybe } from '@/lib/db';
import { clientContext, startSession } from '@/server/session';
import type { Role } from '@/server/session';
import { mergeGuestCart } from '@/server/cart';
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  safeGoogleReturnPath,
  verifyGoogleOAuthState,
} from '@/lib/google-oauth-state';

function failure(request: Request): NextResponse {
  const response = NextResponse.redirect(new URL('/signin?google=failed', request.url));
  response.cookies.delete(GOOGLE_OAUTH_STATE_COOKIE);
  return response;
}

export async function GET(request: Request): Promise<NextResponse> {
  const cfg = googleOAuthConfig();
  const url = new URL(request.url);
  const raw = url.searchParams.get('state') ?? '';
  const [statePart, next64, extra] = raw.split('|');
  const store = await cookies();
  const cookie = store.get(GOOGLE_OAUTH_STATE_COOKIE)?.value ?? '';

  // State must match the browser cookie and be consumed once so a captured
  // callback cannot be replayed to mint another session.
  if (
    !cfg.configured ||
    !statePart ||
    !cookie ||
    extra !== undefined ||
    !verifyGoogleOAuthState(statePart, cookie)
  ) {
    return failure(request);
  }
  store.delete(GOOGLE_OAUTH_STATE_COOKIE);

  let next = '/account';
  try {
    next = safeGoogleReturnPath(
      next64 ? Buffer.from(next64, 'base64url').toString('utf8') : '/account',
    );
  } catch {
    next = '/account';
  }

  const code = url.searchParams.get('code');
  if (!code) return failure(request);

  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId!,
        client_secret: cfg.clientSecret!,
        redirect_uri: `${appConfig().url}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const token = await tokenResponse.json() as { access_token?: string };
    if (!tokenResponse.ok || !token.access_token) throw new Error('token');

    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${token.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });
    const profile = await profileResponse.json() as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    if (!profileResponse.ok || !profile.sub || !profile.email || profile.email_verified !== true) {
      throw new Error('profile');
    }

    const email = profile.email.trim().toLowerCase();
    let user = await queryMaybe<{
      id: string;
      email: string;
      full_name: string;
      phone: string | null;
      role: Role;
      email_verified_at: Date | null;
    }>(
      'SELECT id,email::text AS email,full_name,phone,role,email_verified_at FROM users WHERE email=$1',
      [email],
    );

    if (!user) {
      // Email's unique constraint arbitrates concurrent first sign-ins. On a
      // conflict, read the existing user instead of updating their profile or
      // role as a side effect of OAuth.
      try {
        user = await queryMaybe<{
          id: string;
          email: string;
          full_name: string;
          phone: string | null;
          role: Role;
          email_verified_at: Date | null;
        }>(
          `INSERT INTO users(email,full_name,email_verified_at,password_hash)
           VALUES($1,$2,now(),NULL)
           ON CONFLICT (email) DO NOTHING
           RETURNING id,email::text AS email,full_name,phone,role,email_verified_at`,
          [email, (profile.name ?? email.split('@')[0] ?? 'Customer').slice(0, 180)],
        );
      } catch {
        throw new Error('user');
      }
      if (!user) {
        user = await queryMaybe<{
          id: string;
          email: string;
          full_name: string;
          phone: string | null;
          role: Role;
          email_verified_at: Date | null;
        }>(
          'SELECT id,email::text AS email,full_name,phone,role,email_verified_at FROM users WHERE email=$1',
          [email],
        );
      }
    }

    if (!user) throw new Error('user');

    const context = await clientContext();
    const guestCart = (await cookies()).get('uk_cart')?.value ?? null;
    await startSession(user.id, user.role, context, isProduction());
    await mergeGuestCart(user.id, guestCart);

    return NextResponse.redirect(new URL(next, request.url));
  } catch (error) {
    console.error('[google-auth]', error instanceof Error ? error.message : 'unknown');
    return failure(request);
  }
}
