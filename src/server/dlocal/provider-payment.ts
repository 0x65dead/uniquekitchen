/**
 * One internal shape for "what the payment provider says about a payment".
 *
 * `server/payments.ts` used to take a `DlocalPayment` — the payins response
 * object — straight from the client and read provider fields off it while
 * deciding our state. With a second provider that stops working: Go returns no
 * `status_code`, no `payment_method_flow` and no `bank_transfer`, and its
 * `status` vocabulary is its own. The two realistic ways out are a provider
 * conditional at every field read, or one narrow type that each provider is
 * adapted into before the orchestration sees it. This is the second.
 *
 * The type is deliberately small, and every field on it is either something the
 * application acts on or something an auditor needs:
 *
 *  - ids are kept apart. `providerPaymentId` is theirs, `merchantOrderId` is
 *    ours; conflating them is how a notification for one payment gets applied
 *    to another.
 *  - money is already in kobo, converted once, by the adapter, from the
 *    provider's major-unit decimal. `null` means the provider sent an amount we
 *    could not read as money — which must be recorded and must never be treated
 *    as the amount we asked for.
 *  - `outcome` is the classification. The raw `status` travels alongside it so
 *    the string the provider actually used is what gets stored and shown.
 *
 * Nothing is invented for a provider that does not send it. Go payments carry
 * `statusCode: null`, `paymentMethodFlow: null` and `bankTransfer: null`
 * because dLocal Go returns none of those, and a fabricated `status_code` in
 * our database would be indistinguishable from one a provider really sent.
 */

import type { PaymentProviderId } from '@/lib/config';
import { MoneyError, providerAmountToKobo } from '@/lib/money';

import { classifyDlocalStatus, type DlocalPayment } from './payments';

/** The four outcomes any provider status must be reduced to. */
export type PaymentOutcome = 'paid' | 'failed' | 'pending' | 'unknown';

export interface ProviderPayment {
  /** Which provider produced this. Checked against the payment row's own. */
  provider: PaymentProviderId;
  /** The provider's id for the payment, e.g. `DP-271183` or `D-12345`. */
  providerPaymentId: string;
  /** The key *we* sent, echoed back. Null when the provider omits it. */
  merchantOrderId: string | null;
  /** The provider's amount, converted to kobo. Null when it is not usable. */
  amountKobo: number | null;
  /** The amount exactly as received, for the mismatch record. */
  providerAmount: unknown;
  currency: string | null;
  /** The provider's verbatim status string. Stored as received. */
  status: string;
  statusDetail: string | null;
  /** payins only. Go does not return one, and we do not invent one. */
  statusCode: string | null;
  outcome: PaymentOutcome;
  /** Where to send the customer. Validated by the caller before it is used. */
  redirectUrl: string | null;
  paymentMethodId: string | null;
  paymentMethodFlow: string | null;
  /** payins DIRECT bank-transfer instructions, verbatim. Null for Go. */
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

/** Convert a provider major-unit amount to kobo, or null if it is not money. */
export function amountKoboOrNull(amount: unknown): number | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  try {
    return providerAmountToKobo(amount);
  } catch (error) {
    // A negative or absurd figure. Recorded as a mismatch by the caller rather
    // than thrown: this runs inside a webhook, and an exception there becomes a
    // four-day provider retry loop over a payload we will never accept.
    if (error instanceof MoneyError) return null;
    throw error;
  }
}

/** Adapt a dLocal payins payment object into the internal shape. */
export function normaliseStandardPayment(payment: DlocalPayment): ProviderPayment {
  return {
    provider: 'dlocal',
    providerPaymentId: payment.id,
    merchantOrderId: payment.order_id ?? null,
    amountKobo: amountKoboOrNull(payment.amount),
    providerAmount: payment.amount,
    currency: payment.currency ?? null,
    status: payment.status,
    statusDetail: payment.status_detail ?? null,
    statusCode: payment.status_code ?? null,
    outcome: classifyDlocalStatus(payment.status),
    redirectUrl: payment.redirect_url ?? null,
    paymentMethodId: payment.payment_method_id ?? null,
    paymentMethodFlow: payment.payment_method_flow ?? null,
    bankTransfer: payment.bank_transfer ?? null,
    payload: payment,
    eventKey: `${payment.id}:${payment.status}:${payment.status_code ?? '-'}`,
  };
}
