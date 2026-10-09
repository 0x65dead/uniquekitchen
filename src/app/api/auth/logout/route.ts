import { NextResponse } from 'next/server';

import { endSession } from '@/server/session';

/**
 * End the current browser session.
 *
 * The database revocation is authoritative; deleting the cookie alone would
 * leave a stolen copy usable until expiry. POST avoids logging users out via
 * ordinary link prefetches or crawlers.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    await endSession();

    const response = NextResponse.redirect(
      new URL('/?loggedOut=1', request.url),
      { status: 303 },
    );
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    console.error(
      '[logout]',
      error instanceof Error ? error.message : 'unknown error',
    );

    return NextResponse.json(
      { error: 'We could not safely end your session. Please try again.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
