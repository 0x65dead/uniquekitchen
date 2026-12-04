/**
 * The provider's side of the story.
 *
 * Every statement Paystack makes about money — a notification, a response to a
 * request we sent, a status we polled for — is appended here before anything
 * acts on it. Between them these rows are the only answer to "why does this
 * order say PAID", and they are what an operator or an auditor reads when the
 * answer matters.
 *
 * This was private to `payments.ts` while payments were the only writer.
 * Refunds are a second writer of the same ledger — a refund and the payment it
 * reverses belong on one timeline — so it moved here rather than being copied,
 * for the same reason `recordOrderEvent` did. One definition, one table, one
 * shape of row.
 */

import type { Tx } from '@/lib/db';

import { sanitiseProviderPayload } from './paystack/payments';

export interface PaymentEventInput {
  paymentId: string;
  /**
   * The uniqueness key. Must change exactly when the *meaning* changes, so a
   * redelivery of the same news is a duplicate and a genuine transition is not.
   */
  eventId: string;
  eventType: string;
  status: string | null;
  statusCode: string | null;
  payload: unknown;
  /**
   * True for every payload we persist, and that is not a rubber stamp: an
   * inbound notification is HMAC-verified before it reaches this function and
   * rejected with a 401 if it fails, and an outbound response arrived on a TLS
   * connection this server opened and signed. A payload from an unauthenticated
   * source never gets this far, so there is no path that writes false.
   */
  signatureVerified: boolean;
}

/**
 * Append-only, idempotent. `ON CONFLICT DO NOTHING` on the unique
 * `provider_event_id` is what makes a webhook redelivery a no-op instead of a
 * second stock commit or a second refund.
 *
 * Returns false when the event was already recorded.
 */
export async function recordPaymentEvent(tx: Tx, input: PaymentEventInput): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `INSERT INTO payment_events (
       payment_id, provider_event_id, event_type, status, status_code,
       payload, signature_verified, processed_at
     ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, now())
     ON CONFLICT (provider_event_id) DO NOTHING
     RETURNING id`,
    [
      input.paymentId,
      input.eventId,
      input.eventType,
      input.status,
      input.statusCode,
      JSON.stringify(sanitiseProviderPayload(input.payload)),
      input.signatureVerified,
    ],
  );
  return rows.length > 0;
}
