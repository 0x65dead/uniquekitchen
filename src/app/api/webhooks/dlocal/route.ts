/**
 * dLocal payment notifications — both dLocal payins and dLocal Go.
 *
 * One route for both providers, because `notification_url` is sent per payment
 * and the handler can tell them apart properly: `handleNotification` forks on
 * *which configured secret verifies the raw bytes*, never on a field in the
 * body. Adding a second route would mean a second URL to configure, a second
 * place to get the signature check wrong, and no benefit.
 *
 * This is the only endpoint in the application that may move an order to PAID.
 * The browser coming back from the provider's page proves nothing — a customer
 * can type that URL — so money is recognised here, on a signed server-to-server
 * call, or by an outbound status call we make ourselves.
 *
 * Two details are load-bearing:
 *
 * - The body is read as text and verified *before* it is parsed. `JSON.parse`
 *   followed by `JSON.stringify` does not round-trip byte-for-byte (key order,
 *   `168000.00` becoming `168000`), and both providers' HMACs are over the
 *   exact bytes they sent.
 *
 * - A 200 is returned only after the work is committed. dLocal retries a
 *   non-2xx up to 12 times over 4 days, which is a feature: anything we fail
 *   to record durably, we want sent again.
 */

import { NextResponse } from 'next/server';

import { drainEmailsAfterResponse } from '@/server/email-drain';
import {
  InvalidContentLengthError,
  RequestBodyTooLargeError,
  readBodyAtMost,
} from '@/server/request-body';
import { handleNotification } from '@/server/payments';

// Notifications must never be cached, prerendered, or served from a static
// shell. This endpoint exists only at request time.
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_NOTIFICATION_BODY_BYTES = 1024 * 1024;

export async function POST(request: Request): Promise<NextResponse> {
  // Verify signatures against the original decoded body, but do not buffer an
  // unbounded request from this public endpoint. Valid dLocal payment/refund
  // notifications are small JSON objects; one MiB leaves a generous margin.
  let rawBytes: Uint8Array;
  try {
    rawBytes = await readBodyAtMost(request, MAX_NOTIFICATION_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ received: false }, { status: 413 });
    }
    if (error instanceof InvalidContentLengthError) {
      return NextResponse.json({ received: false }, { status: 400 });
    }
    return NextResponse.json({ received: false }, { status: 400 });
  }
  const rawBody = new TextDecoder().decode(rawBytes);

  // `x-date` is a payins signature input and is absent from a Go notification.
  // It is passed through as received either way; the handler decides what its
  // absence means rather than this route guessing.
  const outcome = await handleNotification({
    rawBody,
    authorization: request.headers.get('authorization'),
    date: request.headers.get('x-date'),
  });

  if (!outcome.ok) {
    // The note is for our logs, not for the caller: an unauthenticated client
    // probing this endpoint learns only the status code.
    if (outcome.status === 401) {
      console.warn('[dlocal] rejected notification: signature verification failed');
      return NextResponse.json({ received: false }, { status: 401 });
    }
    console.warn(`[dlocal] notification not applied (${outcome.status}): ${outcome.note}`);
    return NextResponse.json({ received: false }, { status: outcome.status });
  }

  // A real state change may have just queued the customer's "payment
  // received" email. Sent after this 200 is flushed, never before it — dLocal
  // is waiting on this response and retries anything slow or non-2xx.
  drainEmailsAfterResponse();

  return NextResponse.json({ received: true }, { status: 200 });
}

/**
 * A provider dashboard pings a notification URL to check it is reachable before
 * saving it. Answering GET with a 200 makes that check pass without implying
 * the endpoint does anything on GET.
 */
export function GET(): NextResponse {
  return NextResponse.json({ ok: true, endpoint: 'dlocal-notifications' }, { status: 200 });
}
