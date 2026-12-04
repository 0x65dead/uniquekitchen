/**
 * One internal shape for "what the payment provider says about a payment".
 *
 * `server/payments.ts` never reads Paystack's own objects while deciding our
 * state. The provider payload is adapted into this narrow type first, so the
 * identity checks, the amount check and the state transition are written once
 * against fields whose meaning is ours:
 *
 *  - ids are kept apart. `providerPaymentId` is Paystack's transaction id,
 *    `merchantOrderId` is the reference we chose before the call; conflating
 *    them is how a notification for one payment gets applied to another.
 *  - money is already in kobo. Paystack denominates amounts in kobo natively,
 *    so no major-unit conversion happens here; `null` means the provider sent
 *    an amount we could not read as money — which must be recorded and must
 *    never be treated as the amount we asked for.
 *  - `outcome` is the classification. The raw `status` travels alongside it
 *    so the string the provider actually used is what gets stored and shown.
 *
 * Nothing is invented for a provider that does not send it. Paystack sends no
 * status code and no bank-transfer instructions on a standard transaction, so
 * `statusCode` and `bankTransfer` are null rather than fabricated.
 */

import type { PaymentProviderId } from '@/lib/config';

/** The four outcomes any provider status must be reduced to. */
export type PaymentOutcome = 'paid' | 'failed' | 'pending' | 'unknown';

export interface ProviderPayment {
  /**
   * Which provider produced this. Checked against the payment row's own.
   * 'wallet' is the internal source: a payment settled from the customer's
   * wallet balance, recorded through the same path so an order cannot tell
   * the difference — the money was already ours to hold.
   */
  provider: PaymentProviderId | 'wallet';
  /** The provider's id for the payment (Paystack's numeric transaction id, as text). */
  providerPaymentId: string;
  /** The reference *we* sent, echoed back. Null when the provider omits it. */
  merchantOrderId: string | null;
  /** The provider's amount, in kobo. Null when it is not usable. */
  amountKobo: number | null;
  /** The amount exactly as received, for the mismatch record. */
  providerAmount: unknown;
  currency: string | null;
  /** The provider's verbatim status string. Stored as received. */
  status: string;
  statusDetail: string | null;
  /** Paystack returns no status code; always null. */
  statusCode: string | null;
  outcome: PaymentOutcome;
  /** Where to send the customer. Only set by initialize, never by verify. */
  redirectUrl: string | null;
  paymentMethodId: string | null;
  paymentMethodFlow: string | null;
  /** Standard Paystack transactions carry no transfer instructions; always null. */
  bankTransfer: Record<string, unknown> | null;
  /** The provider payload, for `payment_events`. Sanitised by the writer. */
  payload: unknown;
  /**
   * The part of a `payment_events.provider_event_id` that must change exactly
   * when the *meaning* changes, so a redelivery of the same news is a
   * duplicate and a genuine transition is not.
   */
  eventKey: string;
}
