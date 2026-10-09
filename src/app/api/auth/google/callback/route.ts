import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

import { appConfig, googleOAuthConfig, isProduction } from '@/lib/config';
import { queryMaybe } from '@/lib/db';
import { clientContext, startSession } from '@/server/session';
import type { Role } from '@/server/session';
import { mergeGuestCart } from '@/server/cart';

const STATE_COOKIE = 'uk_google_state';

function safeReturnPath(value: string): string {
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/account';
  try {
    const resolved = new URL(value, 'https://local.invalid');
    return resolved.origin === 'https://local.invalid'
      ? `${resolved.pathname}${resolved.search}${resolved.hash}`
      : '/account';
  } catch {
    return '/account';
  }
}

function validState(raw: string, expected: string): boolean {
  const [value, sig, extra] = raw.split('.');
  const [expectedValue, expectedSig, expectedExtra] = expected.split('.');
  if (!value || !sig || extra !== undefined || expectedExtra !== undefined || value !== expectedValue) return false;
  const actual = Buffer.from(sig);
  const supplied = Buffer.from(expectedSig ?? '');
  const calculated = Buffer.from(createHmac('sha256', process.env.SESSION_SECRET ?? '').update(value).digest('base64url'));
  return (
    actual.length === supplied.length &&
    actual.length === calculated.length &&
    timingSafeEqual(actual, supplied) &&
    timingSafeEqual(actual, calculated)
  );
}

function failure(request: Request): NextResponse {
  const response = NextResponse.redirect(new URL('/signin?google=failed', request.url));
  response.cookies.delete(STATE_COOKIE);
  return response;
}

export async function GET(request: Request): Promise<NextResponse> {
  const cfg = googleOAuthConfig();
  const url = new URL(request.url);
  const raw = url.searchParams.get('state') ?? '';
  const [statePart, next64, extra] = raw.split('|');
  const store = await cookies();
  const cookie = store.get(STATE_COOKIE)?.value ?? '';

  // State is one-time. Clear it on every callback path (success or failure)
  // so a captured callback URL cannot be replayed to mint another session.
  if (!cfg.configured || !statePart || !cookie || extra !== undefined || !validState(statePart, cookie)) {
    return failure(request);
  }
  store.delete(STATE_COOKIE);

  const next = safeReturnPath(next64 ? Buffer.from(next64, 'base64url').toString('utf8') : '/account');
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
      // The unique email constraint arbitrates concurrent first sign-ins.
      // If another callback won the INSERT, re-read that established account
      // instead of turning a harmless race into a failed login.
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
           ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
           RETURNING id,email::text AS email,full_name,phone,role,email_verified_at`,
          [email, (profile.name ?? email.split('@')[0]).slice(0, 180)],
        );
      } catch {
        // Avoid returning database details to the browser; the generic failure
        // below remains the only externally visible response.
        throw new Error('user');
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
