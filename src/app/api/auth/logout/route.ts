import { NextResponse } from 'next/server';

import { appConfig } from '@/lib/config';
import { endSession } from '@/server/session';

export async function POST(): Promise<NextResponse> {
  try {
    await endSession();

    const response = NextResponse.redirect(
      new URL('/?loggedOut=1', appConfig().url),
      { status: 303 },
    );

    response.headers.set('Cache-Control', 'no-store');

    return response;
  } catch (error) {
    console.error(
      '[logout]',
      error instanceof Error ? error.message : 'unknown',
    );

    return NextResponse.redirect(
      new URL('/account?logout=failed', appConfig().url),
      { status: 303 },
    );
  }
}
