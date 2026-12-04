import { NextResponse } from 'next/server';

import { tasksConfig } from '@/lib/config';
import { isDatabaseConfigured } from '@/server/health';
import { reconcilePendingRefunds } from '@/server/refunds';

/**
 * The refund reconciliation sweep, over HTTP, for schedulers with no shell.
 *
 * Same shape and the same guard as `expire-orders`, for a related reason: this
 * endpoint can move an order to REFUNDED and email the customer about it. It
 * only ever does so from a provider statement it fetched itself — so an
 * attacker who got past the bearer token could not *invent* a refund — but
 * they could force a burst of outbound API reads against our Paystack account,
 * which is enough reason to keep it closed.
 *
 * It is a 503 unless `CRON_SECRET` is set, and the comparison is
 * length-constant for the same timing reason.
 *
 * Self-hosted deployments should prefer `npm run task:reconcile-refunds` on a
 * system cron and leave `CRON_SECRET` unset.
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
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'No database configured.' }, { status: 503 });
  }

  const result = await reconcilePendingRefunds();
  if (result.settled > 0 || result.unresolved > 0) {
    // `unresolved` is the one worth waking someone for: Paystack could not tell
    // us about a refund we believe we submitted, which is money in an unknown
    // state. It is logged rather than swallowed even though the sweep will try
    // again in ten minutes.
    console.warn(
      `[tasks] refund sweep: checked ${result.checked}, settled ${result.settled}, ` +
        `still pending ${result.stillPending}, unresolved ${result.unresolved}`,
    );
  }
  return NextResponse.json({ ok: true, ...result }, { status: 200 });
}

/** Vercel Cron invokes scheduled routes with GET; keep auth and behavior identical. */
export async function GET(request: Request): Promise<NextResponse> {
  return POST(request);
}
