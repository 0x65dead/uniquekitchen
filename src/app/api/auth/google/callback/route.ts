import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  appConfig,
  googleOAuthConfig,
  isProduction,
} from '@/lib/config';
import { queryMaybe } from '@/lib/db';
import {
  clientContext,
  startSession,
} from '@/server/session';
import type { Role } from '@/server/session';
import { mergeGuestCart } from '@/server/cart';
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  safeGoogleReturnPath,
  verifyGoogleOAuthState,
} from '@/lib/google-oauth-state';

function failure(): NextResponse {
  const response = NextResponse.redirect(
    new URL('/signin?google=failed', appConfig().url),
  );

  response.cookies.delete(GOOGLE_OAUTH_STATE_COOKIE);

  return response;
}

export async function GET(request: Request): Promise<NextResponse> {
  const cfg = googleOAuthConfig();
  const url = new URL(request.url);

  const rawState = url.searchParams.get('state') ?? '';
  const [statePart, next64, extra] = rawState.split('|');

  const cookieStore = await cookies();
  const stateCookie =
    cookieStore.get(GOOGLE_OAUTH_STATE_COOKIE)?.value ?? '';

  // Require valid, matching OAuth state to prevent forged callbacks
  // and replay of a previously captured callback.
  if (
    !cfg.configured ||
    !statePart ||
    !stateCookie ||
    extra !== undefined ||
    !verifyGoogleOAuthState(statePart, stateCookie)
  ) {
    return failure();
  }

  cookieStore.delete(GOOGLE_OAUTH_STATE_COOKIE);

  let next = '/account';

  try {
    next = safeGoogleReturnPath(
      next64
        ? Buffer.from(next64, 'base64url').toString('utf8')
        : '/account',
    );
  } catch {
    next = '/account';
  }

  const code = url.searchParams.get('code');

  if (!code) {
    return failure();
  }

  try {
    const appUrl = appConfig().url.replace(/\/+$/, '');
    const redirectUri = `${appUrl}/api/auth/google/callback`;

    const tokenResponse = await fetch(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          code,
          client_id: cfg.clientId!,
          client_secret: cfg.clientSecret!,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );

    const token = (await tokenResponse.json()) as {
      access_token?: string;
    };

    if (!tokenResponse.ok || !token.access_token) {
      throw new Error('Google token exchange failed');
    }

    const profileResponse = await fetch(
      'https://openidconnect.googleapis.com/v1/userinfo',
      {
        headers: {
          Authorization: `Bearer ${token.access_token}`,
        },
        signal: AbortSignal.timeout(10_000),
      },
    );

    const profile = (await profileResponse.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    if (
      !profileResponse.ok ||
      !profile.sub ||
      !profile.email ||
      profile.email_verified !== true
    ) {
      throw new Error('Google profile verification failed');
    }

    const email = profile.email.trim().toLowerCase();

    type OAuthUser = {
      id: string;
      email: string;
      full_name: string;
      phone: string | null;
      role: Role;
      email_verified_at: Date | null;
    };

    let user = await queryMaybe<OAuthUser>(
      `SELECT
         id,
         email::text AS email,
         full_name,
         phone,
         role,
         email_verified_at
       FROM users
       WHERE email = $1`,
      [email],
    );

    if (!user) {
      // The unique email constraint handles concurrent first-time sign-ins.
      user = await queryMaybe<OAuthUser>(
        `INSERT INTO users (
           email,
           full_name,
           email_verified_at,
           password_hash
         )
         VALUES ($1, $2, now(), NULL)
         ON CONFLICT (email) DO NOTHING
         RETURNING
           id,
           email::text AS email,
           full_name,
           phone,
           role,
           email_verified_at`,
        [
          email,
          (profile.name ?? email.split('@')[0] ?? 'Customer').slice(
            0,
            180,
          ),
        ],
      );

      // If another request created the user concurrently, load that user.
      if (!user) {
        user = await queryMaybe<OAuthUser>(
          `SELECT
             id,
             email::text AS email,
             full_name,
             phone,
             role,
             email_verified_at
           FROM users
           WHERE email = $1`,
          [email],
        );
      }
    }

    if (!user) {
      throw new Error('Could not find or create the Google user');
    }

    const context = await clientContext();
    const guestCart =
      (await cookies()).get('uk_cart')?.value ?? null;

    await startSession(user.id, user.role, context, isProduction());
    await mergeGuestCart(user.id, guestCart);

    // Always redirect to the configured public origin, never request.url.
    return NextResponse.redirect(new URL(next, `${appUrl}/`));
  } catch (error) {
    console.error(
      '[google-auth]',
      error instanceof Error ? error.message : 'unknown',
    );

    return failure();
  }
}
