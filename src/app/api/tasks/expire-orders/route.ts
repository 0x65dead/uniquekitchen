import { NextResponse } from 'next/server';

import { tasksConfig } from '@/lib/config';
import { isDatabaseConfigured } from '@/server/health';
import { expireStalePayments } from '@/server/payments';
import { pruneExpiredCarts } from '@/server/cart';
import { pruneExpiredRateLimits } from '@/server/rate-limit';
import { pruneExpiredAuthTokens } from '@/server/account';
import { pruneExpiredSessions } from '@/server/session';
import { pruneExpiredHandoffs } from '@/server/mobile-auth';
import { pruneExpiredLoginCodes } from '@/server/phone-otp';

/**
 * The expiry sweep, over HTTP, for platform schedulers that have no shell.
 *
 * This endpoint cancels orders and releases reserved stock, so an unprotected
 * copy of it is a button a stranger can press to empty a shop's order book.
 * It is closed unless `CRON_SECRET` is set, and the comparison is
 * length-constant: a timing oracle on a bearer token is a slow but real way to
 * guess one.
 *
 * Self-hosted deployments should prefer `npm run task:expire-orders` on a
 * system cron and leave `CRON_SECRET` unset, which makes this route a 404 in
 * everything but name.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function authorised(request: Request, secret: string): boolean {
  const header = request.headers.get('authorization') ?? '';
  const offered = header.startsWith('Bearer ') ? header.slice(7) : header;
  if (offered.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < secret.length; i += 1) {
    diff |= offered.charCodeAt(i) ^ secret.charCodeAt(i);
  }
  return diff === 0;
}

export async function POST(request: Request): Promise<NextResponse> {
  const { secret } = tasksConfig();
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: 'Scheduled tasks are not configured on this server.' },
      { status: 503 },
    );
  }
  if (!authorised(request, secret)) {
    // No detail. A caller who guessed wrong learns only that they guessed wrong.
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'No database configured.' }, { status: 503 });
  }

  const result = await expireStalePayments();
  const cartsPruned = await pruneExpiredCarts();
  const rateLimitsPruned = await pruneExpiredRateLimits();
  const authTokensPruned = await pruneExpiredAuthTokens();
  const sessionsPruned = await pruneExpiredSessions();
  // Spent and expired mobile sign-in handoffs. Each row is single-use and
  // lives ninety seconds; without a sweep the table grows by one row for every
  // Google sign-in from the Android app, forever.
  const handoffsPruned = await pruneExpiredHandoffs();
  // Spent and expired phone login codes. Each row holds only a hash, but the
  // table still grows by one row per code request without a sweep.
  const loginCodesPruned = await pruneExpiredLoginCodes();
  if (result.expired > 0 || result.rescued > 0 || result.failed > 0) {
    console.warn(
      `[tasks] expiry sweep: scanned ${result.scanned}, expired ${result.expired}, ` +
        `rescued ${result.rescued}, skipped ${result.skipped}, failed ${result.failed}`,
    );
  }
  return NextResponse.json(
    { ok: true, ...result, cartsPruned, rateLimitsPruned, authTokensPruned, sessionsPruned, handoffsPruned, loginCodesPruned },
    { status: 200 },
  );
}

/** Vercel Cron invokes scheduled routes with GET; keep auth and behavior identical. */
export async function GET(request: Request): Promise<NextResponse> {
  return POST(request);
}
