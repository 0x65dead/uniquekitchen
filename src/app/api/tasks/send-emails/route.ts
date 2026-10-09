/**
 * The email queue drain, over HTTP, for platform schedulers that have no shell.
 *
 * This is the reliable half of email delivery. The `after()` hook in
 * `src/server/email-drain.ts` handles the happy path; this is what retries a
 * message whose first attempt hit a relay that was down, and what sends
 * everything that piled up while SMTP was unconfigured.
 *
 * Protected exactly like the expiry sweep, and for a weaker but real reason:
 * an open drain is not destructive, but it is an unauthenticated way to make a
 * server dial out and burn a mail quota. Closed unless `CRON_SECRET` is set,
 * with a length-constant comparison.
 *
 * Self-hosted deployments should prefer `npm run task:send-emails` on a system
 * cron and leave `CRON_SECRET` unset.
 */

import { NextResponse } from 'next/server';

import { tasksConfig } from '@/lib/config';
import { isDatabaseConfigured } from '@/server/health';
import { deliverPending } from '@/server/notifications';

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

  const result = await deliverPending(50);

  // Said plainly rather than reported as success. A scheduler hitting this
  // every five minutes on a server with no SMTP host should be able to see
  // why nothing is ever sent.
  if (!result.configured) {
    return NextResponse.json(
      { ok: true, configured: false, note: 'No SMTP host configured; nothing was claimed.' },
      { status: 200 },
    );
  }
  if (result.failed > 0) {
    console.warn(
      `[tasks] email drain: sent ${result.sent}, failed ${result.failed}, ` +
        `abandoned ${result.abandoned}`,
    );
  }
  return NextResponse.json({ ok: true, ...result }, { status: 200 });
}

/** Vercel Cron invokes scheduled routes with GET; keep auth and behavior identical. */
export async function GET(request: Request): Promise<NextResponse> {
  return POST(request);
}
