import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

import { appConfig, googleOAuthConfig, isProduction } from '@/lib/config';
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_OAUTH_STATE_TTL_SECONDS,
  safeGoogleReturnPath,
  signGoogleOAuthState,
} from '@/lib/google-oauth-state';

export async function GET(request: Request): Promise<NextResponse> {
  const cfg = googleOAuthConfig();
  if (!cfg.configured) {
    return NextResponse.redirect(new URL('/signin?google=unavailable', request.url));
  }

  const url = new URL(request.url);
  const next = safeGoogleReturnPath(url.searchParams.get('next'));
  const nonce = randomBytes(32).toString('base64url');
  const signature = signGoogleOAuthState(nonce);
  const state = `${nonce}.${signature}`;

  const store = await cookies();
  store.set(GOOGLE_OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax',
    path: '/api/auth/google',
    maxAge: GOOGLE_OAUTH_STATE_TTL_SECONDS,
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
