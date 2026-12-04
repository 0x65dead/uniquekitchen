/**
 * Payment orchestration: the bridge between Paystack and our tables.
 *
 * Paystack is the only payment provider. `payments.provider` records that on
 * every attempt opened now; rows written before the switch may name a retired
 * provider, and every decision about such a row — which client could ask,
 * which refund API may touch it — is routed from that column, so a historical
 * row is never silently re-pointed at Paystack.
 *
 * Provider payloads are adapted into one internal shape, `ProviderPayment`,
 * before any of this code reads them (see `paystack/provider-payment.ts`).
 *
 * Three rules shape everything here.
 *
 * 1. **The order exists before the payment.** A customer who abandons, fails,
 *    or retries still has `UK-23092026-4` to quote at us. Nothing in this file
 *    ever creates an order; it only attaches money to one that already exists.
 *
 * 2. **The provider decides whether money arrived, and we ask it directly.**
 *    Never the browser. `/pay` returns the customer to a page that reads our
 *    own row, and that row only moves on a signature-verified webhook
 *    (confirmed by our own verify call) or an outbound verify call we made
 *    ourselves.
 *
 * 3. **The reservation row is written before the provider call.** If the
 *    initialize POST times out we still know the reference we used, so the
 *    recovery path is a verify lookup rather than a re-send. Re-sending is
 *    how customers get charged twice.
 */

import { randomUUID } from 'node:crypto';

import {
  appConfig,
  commerceConfig,
  paystackConfig,
  type PaystackEnvironment,
  paymentProviderConfig,
  paymentProviderLabel,
  sessionSecret,
  type PaymentProviderId,
} from '@/lib/config';
import { isPgError, PG_ERROR, query, queryMaybe, queryOne, withTransaction, type Tx } from '@/lib/db';
import { paymentReturnCallbackUrl } from '@/lib/payment-return-token';
import { koboFromDb } from '@/lib/money';
import {
  canTransitionPayment,
  customerCanActOnPayment,
  customerCanRetryPayment,
  paymentMoneyArrived,
  type PaymentState,
} from '@/lib/order-state';

import {
  PaystackApiError,
  PaystackNotConfiguredError,
  PaystackTransportError,
  initializeTransaction,
  normalisePaystackPayment,
  verifyTransaction,
} from './paystack/payments';
import { verifyPaystackSignature } from './paystack/signature';
import type { ProviderPayment } from './paystack/provider-payment';
import { recordOrderEvent } from './order-events';
import { recordPaymentEvent } from './payment-events';
import { handleRefundNotification } from './refunds';
import { EMAIL_TEMPLATE, queueOrderEmail, type EmailTemplate } from './notifications';
import { findOrder } from './order-view';

/** What the payment pages need. Deliberately free of provider payloads. */
export interface PaymentView {
  id: string;
  orderId: string;
  orderNumber: string;
  attempt: number;
  /** Which provider opened this attempt, verbatim from `payments.provider`. */
  provider: string;
  state: PaymentState;
  amountKobo: number;
  currency: string;
  providerPaymentId: string | null;
  providerOrderId: string;
  /**
   * Where to send the customer. Null until the provider has answered.
   *
   * Validated before it is stored, and validated again before it is used —
   * see `paymentRedirectTarget`.
   */
  redirectUrl: string | null;
  /** Bank-transfer instructions. Paystack's standard checkout issues none; always null. */
  bankTransfer: Record<string, unknown> | null;
  providerStatus: string | null;
  providerStatusDetail: string | null;
  expiresAt: Date | null;
}

export type StartPaymentFailure =
  /** No such order number, or the viewer may not see it. */
  | 'NOT_FOUND'
  /** Already paid, cancelled, or refunded — there is nothing to pay. */
  | 'NOT_PAYABLE'
  /** Paystack credentials are absent. An honest configuration state, not a bug. */
  | 'NOT_CONFIGURED'
  /** The provider answered, and said no. */
  | 'PROVIDER_ERROR'
  /** The provider did not answer. The attempt is recoverable; do not re-send. */
  | 'PROVIDER_UNREACHABLE'
  /**
   * A creation whose outcome is unknown and could not be resolved by looking
   * the reference up. Re-sending could charge twice, so the attempt waits
   * for an operator.
   */
  | 'PROVIDER_AMBIGUOUS'
  /**
   * The open attempt belongs to a provider this server is no longer configured
   * for. Nothing is re-sent and nothing is failed; an operator reconciles it.
   */
  | 'PROVIDER_MISMATCH';

export type StartPaymentResult =
  | { ok: true; payment: PaymentView; reused: boolean }
  | { ok: false; reason: StartPaymentFailure; message: string };

export interface StartPaymentInput {
  orderNumber: string;
}

/** Event types written to `payment_events.event_type`. */
export const PAYMENT_EVENT = {
  CREATED: 'payment.created',
  NOTIFICATION: 'payment.notification',
  POLLED: 'payment.polled',
  FAILED_TO_CREATE: 'payment.create_failed',
  AMOUNT_MISMATCH: 'payment.amount_mismatch',
  /**
   * A creation POST whose outcome we never learned. The marker the recovery
   * path reads: while it exists, nothing re-sends that attempt's key
   * automatically and the expiry sweep leaves the order alone.
   */
  CREATE_AMBIGUOUS: 'payment.create_ambiguous',
  /**
   * A provider payload that does not match the reservation it claims — wrong
   * merchant order id, wrong currency, or a second provider payment id for an
   * attempt that already has one. Recorded, never applied.
   */
  VALIDATION_MISMATCH: 'payment.validation_mismatch',
} as const;

/**
 * Event types written to `order_events.event_type` by this module.
 *
 * Refund events are not listed here — they are `REFUND_EVENT` in
 * `server/refunds.ts`, next to the code that writes them.
 */
export const ORDER_PAYMENT_EVENT = {
  STARTED: 'payment.started',
  SUCCEEDED: 'payment.succeeded',
  FAILED: 'payment.failed',
  AWAITING_TRANSFER: 'payment.awaiting_transfer',
} as const;

const LIVE_STATES: readonly PaymentState[] = ['PENDING', 'PROCESSING', 'AWAITING_TRANSFER'];

const PAYMENT_COLUMNS = `
  id, order_id, attempt, provider, provider_payment_id, provider_order_id,
  payment_method_id, payment_method_flow, amount_kobo, currency, state,
  provider_status, provider_status_code, provider_status_detail,
  redirect_url, bank_transfer, expires_at, environment, created_at, updated_at
`;

interface PaymentRow {
  id: string;
  order_id: string;
  attempt: number;
  /** 'paystack' for every attempt opened now; older rows may name a retired provider. Text, not an enum, exactly as the column is. */
  provider: string;
  provider_payment_id: string | null;
  provider_order_id: string;
  payment_method_id: string | null;
  payment_method_flow: string | null;
  amount_kobo: string | number;
  currency: string;
  state: PaymentState;
  provider_status: string | null;
  provider_status_code: string | null;
  provider_status_detail: string | null;
  redirect_url: string | null;
  bank_transfer: Record<string, unknown> | null;
  expires_at: Date | null;
  environment: string;
  /** When the reservation was written. Used to tell an in-flight POST from a lost one. */
  created_at: Date;
}

interface OrderPaymentRow {
  id: string;
  order_number: string;
  payment_state: PaymentState;
  total_kobo: string | number;
  currency: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
}

function toView(row: PaymentRow, orderNumber: string): PaymentView {
  return {
    id: row.id,
    orderId: row.order_id,
    orderNumber,
    attempt: row.attempt,
    provider: row.provider,
    state: row.state,
    amountKobo: koboFromDb(row.amount_kobo),
    currency: row.currency,
    providerPaymentId: row.provider_payment_id,
    providerOrderId: row.provider_order_id,
    redirectUrl: row.redirect_url,
    bankTransfer: row.bank_transfer,
    providerStatus: row.provider_status,
    providerStatusDetail: row.provider_status_detail,
    expiresAt: row.expires_at,
  };
}

/**
 * The reference we send to Paystack.
 *
 * A Paystack `reference` identifies exactly one transaction, and
 * `GET /transaction/verify/{reference}` reads it back — which is what makes a
 * lost initialize response recoverable by lookup rather than by re-sending.
 * A retry needs a distinct reference, and the suffix keeps the order number
 * legible in Paystack's dashboard: `UK-23092026-4-R2`.
 */
export function providerOrderIdFor(orderNumber: string, attempt: number): string {
  return attempt <= 1 ? orderNumber : `${orderNumber}-R${attempt}`;
}

/**
 * Paystack puts no event id in its webhook body, so there is nothing
 * naturally unique to dedupe on. The payment id alone would be wrong: PENDING
 * and then PAID for one payment are two events, and deduping on `id` would
 * drop the one that matters.
 *
 * The adapter therefore builds an `eventKey` that changes exactly when the
 * meaning changes — transaction id plus status. A redelivery of the same
 * news is a duplicate; a genuine transition is not. Paystack retries a
 * webhook it does not see a 200 for, and this is what makes those retries
 * free.
 */
export function notificationEventId(payment: ProviderPayment): string {
  return payment.eventKey;
}

/** The provider and environment a new attempt is opened against. */
interface ActiveProvider {
  provider: PaymentProviderId;
  environment: PaystackEnvironment;
}

// ---------------------------------------------------------------------------
// Starting a payment
// ---------------------------------------------------------------------------

/**
 * Open (or resume) a payment for an order.
 *
 * Runs as reserve → call → record, in three steps with the provider call
 * deliberately outside any transaction. Holding a row lock across a network
 * call to another company is how a slow provider becomes a database outage.
 */
export async function startPayment(input: StartPaymentInput): Promise<StartPaymentResult> {
  // Paystack is the only provider and the selection is explicit: a server
  // without credentials reports "not configured" and nothing falls back to
  // any other way of taking money. See `paymentProviderConfig`.
  const selection = paymentProviderConfig();
  if (!selection.configured) {
    return {
      ok: false,
      reason: 'NOT_CONFIGURED',
      message: 'Online payment is not configured on this server yet.',
    };
  }

  const active: ActiveProvider = {
    provider: selection.provider,
    environment: selection.environment,
  };

  const reserved = await reserveAttempt(input, active);
  if (!reserved.ok) return reserved;
  if (reserved.resume) {
    return { ok: true, payment: toView(reserved.payment, reserved.order.order_number), reused: true };
  }

  return completeAttempt(reserved.order, reserved.payment, {
    lookupFirst: reserved.lookupFirst,
    mayCreate: reserved.mayCreate,
  }, active);
}

export type WalletDebitOutcome =
  | { ok: true; ledgerReference: string }
  | { ok: false; message: string };

export type WalletSettleResult =
  | { ok: true; payment: PaymentView }
  | { ok: false; reason: StartPaymentFailure; message: string };

/**
 * Settle an order from the customer's wallet balance.
 *
 * The wallet owns the money; this function owns the order. The debit happens
 * through the callback, inside THIS transaction, against the locked order —
 * so "balance went down" and "order became PAID" commit together or not at
 * all, and the stock commit and the customer's email ride along through the
 * ordinary `applyToOrder` path, exactly as if Paystack had been paid. The
 * payment row is recorded with provider 'wallet': it is a real payment, and
 * the refund desk can see where the money came from.
 *
 * A live Paystack attempt blocks a wallet payment rather than being
 * cancelled under the customer: if they complete that attempt afterwards,
 * its webhook would arrive for a superseded row and real money could go
 * unrecognised. They finish it, or wait for it to expire, first.
 */
export async function settleOrderWithWalletPayment(input: {
  orderNumber: string;
  debit: (tx: Tx, order: OrderPaymentRow) => Promise<WalletDebitOutcome>;
}): Promise<WalletSettleResult> {
  return withTransaction(async (tx): Promise<WalletSettleResult> => {
    const order = await tx.queryMaybe<OrderPaymentRow>(
      `SELECT o.id, o.order_number, o.payment_state, o.total_kobo, o.currency,
              o.contact_name, o.contact_phone,
              COALESCE(o.guest_email, u.email) AS contact_email
         FROM orders o
         LEFT JOIN users u ON u.id = o.user_id
        WHERE o.order_number = $1
        FOR UPDATE OF o`,
      [input.orderNumber],
    );

    if (!order) {
      return { ok: false, reason: 'NOT_FOUND', message: 'We could not find that order.' };
    }

    if (!customerCanActOnPayment(order.payment_state)) {
      return {
        ok: false,
        reason: 'NOT_PAYABLE',
        message:
          order.payment_state === 'PAID'
            ? 'This order is already paid.'
            : 'This order can no longer be paid for.',
      };
    }

    const live = await tx.queryMaybe<PaymentRow>(
      `SELECT ${PAYMENT_COLUMNS} FROM payments
        WHERE order_id = $1 AND state = ANY($2::payment_state[])
        ORDER BY attempt DESC LIMIT 1`,
      [order.id, LIVE_STATES],
    );
    if (live) {
      return {
        ok: false,
        reason: 'NOT_PAYABLE',
        message:
          'You have a Paystack payment in progress for this order. Finish it, or wait for it to expire, before paying from your wallet.',
      };
    }

    const debit = await input.debit(tx, order);
    if (!debit.ok) {
      return { ok: false, reason: 'NOT_PAYABLE', message: debit.message };
    }

    const next = await tx.queryOne<{ attempt: number }>(
      `SELECT COALESCE(MAX(attempt), 0) + 1 AS attempt FROM payments WHERE order_id = $1`,
      [order.id],
    );

    const totalKobo = koboFromDb(order.total_kobo);
    const row = await tx.queryOne<PaymentRow>(
      `INSERT INTO payments (
         order_id, attempt, provider, provider_payment_id, provider_order_id,
         payment_method_id, payment_method_flow, amount_kobo, currency, state,
         provider_status, provider_status_detail, environment
       ) VALUES ($1, $2, 'wallet', $3, $4, 'WALLET', 'WALLET', $5, $6, 'PAID', 'success', $7, $8)
       RETURNING ${PAYMENT_COLUMNS}`,
      [
        order.id,
        next.attempt,
        debit.ledgerReference,
        `${order.order_number}-W${next.attempt}`,
        totalKobo,
        order.currency,
        'Paid from wallet balance',
        paystackConfig().environment,
      ],
    );

    const provider: ProviderPayment = {
      provider: 'wallet',
      providerPaymentId: debit.ledgerReference,
      merchantOrderId: row.provider_order_id,
      amountKobo: totalKobo,
      providerAmount: totalKobo,
      currency: order.currency,
      status: 'success',
      statusDetail: 'Paid from wallet balance',
      statusCode: null,
      outcome: 'paid',
      redirectUrl: null,
      paymentMethodId: 'WALLET',
      paymentMethodFlow: 'WALLET',
      bankTransfer: null,
      payload: { source: 'wallet' },
      eventKey: 'wallet',
    };

    await applyToOrder(tx, order, row, provider);
    return { ok: true, payment: toView(row, order.order_number) };
  });
}

type ReserveResult =
  /** A finished payment already exists. Send the customer back to it. */
  | { ok: true; resume: true; order: OrderPaymentRow; payment: PaymentRow }
  /**
   * A reservation that still needs a provider call.
   *
   * `lookupFirst` is true when this reference may already have reached
   * Paystack — an earlier request whose POST we lost the answer to, or a
   * concurrent request that is POSTing right now. Asking before sending is
   * what stops a lost response from becoming a second charge.
   *
   * `mayCreate` is false only for the concurrent case: the request that won
   * the race owns the POST, and a second POST with the same key would be
   * rejected as a duplicate and would wrongly fail the winner's row.
   */
  | {
      ok: true;
      resume: false;
      order: OrderPaymentRow;
      payment: PaymentRow;
      lookupFirst: boolean;
      mayCreate: boolean;
    }
  | { ok: false; reason: StartPaymentFailure; message: string };

/**
 * Step one: decide, under a lock, whether this call opens a new attempt or
 * joins one already in flight.
 *
 * The partial unique index `payments_one_live_per_order_idx` makes "one live
 * payment per order" a database guarantee rather than a hope, so two tabs
 * pressing Pay at the same instant cannot produce two Paystack transactions for one
 * order. The loser of that race catches the unique violation and re-reads.
 */
async function reserveAttempt(
  input: StartPaymentInput,
  active: ActiveProvider,
): Promise<ReserveResult> {
  return withTransaction(async (tx): Promise<ReserveResult> => {
    // FOR UPDATE on the order, not the payment: the payment row we care about
    // may not exist yet, and you cannot lock a row that isn't there.
    const order = await tx.queryMaybe<OrderPaymentRow>(
      `SELECT o.id, o.order_number, o.payment_state, o.total_kobo, o.currency,
              o.contact_name, o.contact_phone,
              COALESCE(o.guest_email, u.email) AS contact_email
         FROM orders o
         LEFT JOIN users u ON u.id = o.user_id
        WHERE o.order_number = $1
        FOR UPDATE OF o`,
      [input.orderNumber],
    );

    if (!order) {
      return { ok: false, reason: 'NOT_FOUND', message: 'We could not find that order.' };
    }

    if (!customerCanActOnPayment(order.payment_state)) {
      return {
        ok: false,
        reason: 'NOT_PAYABLE',
        message:
          order.payment_state === 'PAID'
            ? 'This order is already paid.'
            : 'This order can no longer be paid for.',
      };
    }

    // An attempt already in flight. Two shapes, and they are not the same:
    const live = await tx.queryMaybe<PaymentRow>(
      `SELECT ${PAYMENT_COLUMNS} FROM payments
        WHERE order_id = $1 AND state = ANY($2::payment_state[])
        ORDER BY attempt DESC LIMIT 1`,
      [order.id, LIVE_STATES],
    );

    if (live) {
      // (a) Complete: the provider answered and we have somewhere to send the
      //     customer. Reuse it — pressing Pay twice should not cost twice.
      if (live.redirect_url ?? live.bank_transfer) {
        return { ok: true, resume: true, order, payment: live };
      }
      // (b) Incomplete: a reservation whose provider call never finished.
      //     Complete it with the SAME reference; the completion path looks
      //     the reference up first if the first call may have landed.
      return { ok: true, resume: false, order, payment: live, lookupFirst: true, mayCreate: true };
    }

    // No live payment to join, so this would be a *new* attempt — a stricter
    // permission than resuming. PROCESSING reaches here only when its payment
    // row has gone, which is not a reason to charge the customer again.
    if (!customerCanRetryPayment(order.payment_state)) {
      return {
        ok: false,
        reason: 'NOT_PAYABLE',
        message: 'A payment for this order is already being processed.',
      };
    }

    // A fresh attempt. `attempt` is allocated under the order lock, so the
    // max+1 read cannot race — and the unique index on (order_id, attempt)
    // would catch it if the lock were ever removed.
    const next = await tx.queryOne<{ attempt: number }>(
      `SELECT COALESCE(MAX(attempt), 0) + 1 AS attempt FROM payments WHERE order_id = $1`,
      [order.id],
    );

    const providerOrderId = providerOrderIdFor(order.order_number, next.attempt);

    try {
      const row = await tx.queryOne<PaymentRow>(
        `INSERT INTO payments (
           order_id, attempt, provider, provider_order_id, payment_method_id,
           amount_kobo, currency, state, environment
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', $8)
         RETURNING ${PAYMENT_COLUMNS}`,
        [
          order.id,
          next.attempt,
          // Stamped at reservation time, so every later decision about this
          // payment is routed from the row rather than from current config.
          active.provider,
          providerOrderId,
          // No method is chosen on our side: the customer picks card,
          // transfer or USSD on Paystack's page, and the method is recorded
          // from Paystack's verified response when the payment lands.
          null,
          koboFromDb(order.total_kobo),
          order.currency,
          active.environment,
        ],
      );
      // Brand new key. Nothing to look up — go straight to the provider.
      return { ok: true, resume: false, order, payment: row, lookupFirst: false, mayCreate: true };
    } catch (error) {
      // Lost the race for the single live slot. The winner's row is the
      // answer; re-reading it is more useful to the customer than an error.
      if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION)) {
        const winner = await tx.queryMaybe<PaymentRow>(
          `SELECT ${PAYMENT_COLUMNS} FROM payments
            WHERE order_id = $1 AND state = ANY($2::payment_state[])
            ORDER BY attempt DESC LIMIT 1`,
          [order.id, LIVE_STATES],
        );
        if (winner) {
          return {
            ok: true,
            resume: false,
            order,
            payment: winner,
            lookupFirst: true,
            mayCreate: false,
          };
        }
      }
      throw error;
    }
  });
}

function providerPayloadRejected(outcome: RecordOutcome): StartPaymentResult {
  console.warn(
    `[payments] provider payload rejected (${outcome.rejected}) for payment ${outcome.row.id}`,
  );
  return {
    ok: false,
    reason: 'PROVIDER_ERROR',
    message:
      'The payment provider answered with details that do not match this order, so we stopped. ' +
      'Nothing has been charged. Please contact us with your order number.',
  };
}

/**
 * Step two: talk to Paystack, then step three: record what it said.
 *
 * Routed from `payments.provider`, not from the current configuration. An
 * attempt opened through a provider this server no longer uses is never
 * completed through Paystack: the reference we reserved means something only
 * to the provider it was created for, and a cross-provider completion would
 * create a second payment for one order.
 */
async function completeAttempt(
  order: OrderPaymentRow,
  reservation: PaymentRow,
  mode: { lookupFirst: boolean; mayCreate: boolean },
  active: ActiveProvider,
): Promise<StartPaymentResult> {
  if (reservation.provider !== 'paystack') {
    // A row written before the provider switch, or by a version of this code
    // we do not recognise. Nothing is sent and nothing is failed: the attempt
    // may be real at the other provider, and only an operator can say.
    const known: Record<string, PaymentProviderId> = { paystack: 'paystack' };
    return {
      ok: false,
      reason: 'PROVIDER_MISMATCH',
      message:
        `This order already has a payment open with ${paymentProviderLabel(
          known[reservation.provider] ?? null,
        )}, and this server now takes payment through ${paymentProviderLabel(active.provider)}. ` +
        'Please contact us with your order number and we will finish it for you.',
    };
  }

  if (!mode.mayCreate) {
    // Another request holds this reference and is mid-POST. Re-sending would
    // be refused as a duplicate and would wrongly fail the winner's row.
    return {
      ok: false,
      reason: 'PROVIDER_UNREACHABLE',
      message: 'A payment is already being opened for this order. Please refresh in a moment.',
    };
  }

  // A previous initialize for this same reference may have landed while its
  // answer was lost. Verify is the lookup: Paystack reads a transaction back
  // by the reference we chose, so we ask before we send.
  if (mode.lookupFirst && reservation.redirect_url === null) {
    const recovered = await recoverExistingTransaction(reservation, order);
    if (recovered !== null) return recovered;
  }

  const email = order.contact_email;
  if (email === null || email.trim() === '') {
    // Paystack cannot open a transaction without a customer email. This is a
    // data problem on our side, not a provider refusal, and it is reported
    // as one rather than dressed up as a decline.
    return {
      ok: false,
      reason: 'PROVIDER_ERROR',
      message:
        'We do not have an email address for this order, so the payment page cannot be opened. ' +
        'Please contact us with your order number.',
    };
  }

  const base = appConfig().url;

  try {
    const initialized = await initializeTransaction({
      reference: reservation.provider_order_id,
      amountKobo: koboFromDb(reservation.amount_kobo),
      email,
      callbackUrl: paymentReturnCallbackUrl(
        base,
        order.order_number,
        order.id,
        reservation.id,
        sessionSecret(),
      ),
      orderNumber: order.order_number,
    });

    if (initialized.reference !== reservation.provider_order_id) {
      // Paystack answered about a different transaction than the one we
      // reserved. Nothing about it is believed and nobody is sent anywhere.
      console.warn(
        `[payments] initialize answered with reference ${initialized.reference} for reservation ${reservation.provider_order_id}`,
      );
      return {
        ok: false,
        reason: 'PROVIDER_ERROR',
        message:
          'The payment provider answered with details that do not match this order, so we stopped. ' +
          'Nothing has been charged. Please contact us with your order number.',
      };
    }

    // A redirect URL is a place we are about to send a customer, so it is
    // checked before it is stored rather than at the moment of use — and
    // checked again there (`paymentRedirectTarget`). Only Paystack's own
    // checkout host is acceptable.
    if (!isPaystackCheckoutUrl(initialized.authorizationUrl)) {
      console.warn('[payments] refused an initialize redirect outside the Paystack checkout domain');
      return {
        ok: false,
        reason: 'PROVIDER_ERROR',
        message:
          'The payment provider did not return a usable payment page. Please try again, or contact us with your order number.',
      };
    }

    const stored = await withTransaction(async (tx) => {
      const row = await tx.queryOne<PaymentRow>(
        `UPDATE payments SET redirect_url = $2, updated_at = now()
          WHERE id = $1 RETURNING ${PAYMENT_COLUMNS}`,
        [reservation.id, initialized.authorizationUrl],
      );
      await recordPaymentEvent(tx, {
        paymentId: row.id,
        eventId: `${reservation.provider_order_id}:create:${randomUUID()}`,
        eventType: PAYMENT_EVENT.CREATED,
        status: null,
        statusCode: null,
        payload: { reference: initialized.reference },
        signatureVerified: true,
      });
      await recordOrderEvent(tx, order.id, ORDER_PAYMENT_EVENT.STARTED, order.payment_state, order.payment_state, {
        provider: 'paystack',
        reference: initialized.reference,
      });
      return row;
    });

    return { ok: true, payment: toView(stored, order.order_number), reused: false };
  } catch (error) {
    if (error instanceof PaystackNotConfiguredError) {
      return {
        ok: false,
        reason: 'NOT_CONFIGURED',
        message: 'Online payment is not configured on this server yet.',
      };
    }

    if (error instanceof PaystackTransportError) {
      // Deliberately leaves the reservation PENDING with no redirect. The
      // next press of Pay recovers it by reference. Failing it here would
      // orphan a transaction that may well have been created at Paystack.
      return {
        ok: false,
        reason: 'PROVIDER_UNREACHABLE',
        message:
          'We could not reach Paystack. Your order is safe — please try again in a moment.',
      };
    }

    if (error instanceof PaystackApiError) {
      await failPaystackReservation(reservation, error);
      return {
        ok: false,
        reason: 'PROVIDER_ERROR',
        message: 'Paystack declined to start this payment. Please try again, or contact us.',
      };
    }

    throw error;
  }
}

/** True only for an HTTPS URL on Paystack's checkout host. */
function isPaystackCheckoutUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.host === paystackConfig().checkoutHost;
  } catch {
    return false;
  }
}

/**
 * A lost initialize answer, resolved by asking Paystack about the reference.
 *
 * Returns a finished answer when the lookup settles the question, or null
 * when Paystack has no transaction under this reference — the one case where
 * falling through to a fresh initialize is safe, because nothing was created.
 *
 * When a transaction *does* exist but is still unpaid, we hold its
 * authorization URL no longer (it was in the lost response, and verify does
 * not return it). The reservation is closed and the customer is told to press
 * Pay again, which opens a new attempt under a new reference; the abandoned
 * transaction can never be paid, because nobody was ever sent to it.
 */
async function recoverExistingTransaction(
  reservation: PaymentRow,
  order: OrderPaymentRow,
): Promise<StartPaymentResult | null> {
  let transaction;
  try {
    transaction = await verifyTransaction(reservation.provider_order_id);
  } catch (error) {
    if (error instanceof PaystackApiError && error.isNotFound) return null;
    if (error instanceof PaystackApiError || error instanceof PaystackTransportError) {
      // We could not ask. That is not the same as "it does not exist", and
      // creating on top of an unknown is how a customer gets two payable
      // transactions for one order.
      return {
        ok: false,
        reason: 'PROVIDER_UNREACHABLE',
        message:
          'We could not check an earlier payment attempt with Paystack. Your order is safe — please try again in a moment.',
      };
    }
    throw error;
  }

  const provider = normalisePaystackPayment(transaction);

  if (provider.outcome === 'pending' || provider.outcome === 'unknown') {
    await failReservation(
      reservation,
      'Initialize response was lost; the transaction exists at Paystack but its checkout URL is unrecoverable.',
      null,
      { reference: reservation.provider_order_id, recovered_status: provider.status },
    );
    return {
      ok: false,
      reason: 'PROVIDER_ERROR',
      message:
        'An earlier attempt to open the payment page did not finish. Nothing has been charged — ' +
        'please press Pay again and a fresh payment page will open.',
    };
  }

  const recorded = await recordProviderPayment(
    reservation,
    order,
    provider,
    PAYMENT_EVENT.POLLED,
    `${provider.eventKey}:recover`,
  );
  if (!recorded.applied) return providerPayloadRejected(recorded);
  return { ok: true, payment: toView(recorded.row, order.order_number), reused: true };
}

/**
 * Everything about a provider payload that has to agree with our reservation
 * before the payload is believed.
 *
 * Returns the name of the first field that disagrees, or null. Four checks,
 * each of them a way an order could otherwise be moved by a payment that is
 * not its own:
 *
 *  - **provider**: a payload adapted from one provider must never be applied
 *    to a row opened through the other.
 *  - **provider payment id**: an attempt that already carries an id must not
 *    be re-pointed at a different one. This is what stops a notification
 *    naming a forged or unrelated payment from attaching itself to an order
 *    through the merchant key.
 *  - **merchant order id**: the key the provider echoes must be the key we
 *    reserved. Checked only when the provider sends one — payins omits
 *    `order_id` on some notification shapes, and a missing field is not a
 *    mismatch.
 *  - **currency**: a payment denominated in something other than the order's
 *    currency is not this order's payment, whatever the number says.
 */
function describeMismatch(row: PaymentRow, provider: ProviderPayment): string | null {
  if (provider.provider !== row.provider) return 'provider';

  if (row.provider_payment_id !== null && row.provider_payment_id !== provider.providerPaymentId) {
    return 'provider_payment_id';
  }

  if (provider.merchantOrderId !== null && provider.merchantOrderId !== row.provider_order_id) {
    return 'order_id';
  }

  if (
    provider.currency !== null &&
    provider.currency.toUpperCase() !== row.currency.toUpperCase()
  ) {
    return 'currency';
  }

  return null;
}

/**
 * The single place a provider payload turns into our state.
 *
 * Every path funnels through here — payins create, Go create, either
 * provider's notification, either provider's status poll — so the identity
 * checks, the amount check, the sanitising and the state transition cannot be
 * remembered on one path and forgotten on another.
 *
 * It takes the adapted `ProviderPayment` rather than a provider's own object.
 * That is what lets one function serve both providers without a single
 * provider conditional in it.
 */
/**
 * What happened when a provider payload met our reservation.
 *
 * `applied: false` means the payload was recorded as evidence and deliberately
 * not acted on. Callers must treat it as a refusal, not a success: a webhook
 * says so in its note, a creation reports it to the customer, and the expiry
 * sweep counts it as "no answer" rather than as permission to release stock.
 */
interface RecordOutcome {
  row: PaymentRow;
  applied: boolean;
  /** The field that disagreed, or 'amount'. Null when applied. */
  rejected: string | null;
}

async function recordProviderPayment(
  reservation: PaymentRow,
  order: OrderPaymentRow,
  provider: ProviderPayment,
  eventType: string,
  eventId?: string,
): Promise<RecordOutcome> {
  return withTransaction(async (tx) => {
    const row = await tx.queryOne<PaymentRow>(
      `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE id = $1 FOR UPDATE`,
      [reservation.id],
    );

    const bankTransfer = provider.bankTransfer;
    const target = resolveState(provider.outcome, bankTransfer !== null);

    await recordPaymentEvent(tx, {
      paymentId: row.id,
      eventId: eventId ?? `${provider.providerPaymentId}:create:${randomUUID()}`,
      eventType,
      status: provider.status,
      statusCode: provider.statusCode,
      payload: provider.payload,
      signatureVerified: true,
    });

    const mismatch = describeMismatch(row, provider);
    if (mismatch !== null) {
      await recordPaymentEvent(tx, {
        paymentId: row.id,
        eventId: `${provider.providerPaymentId}:invalid:${mismatch}`,
        eventType: PAYMENT_EVENT.VALIDATION_MISMATCH,
        status: provider.status,
        statusCode: provider.statusCode,
        payload: {
          field: mismatch,
          expected_provider: row.provider,
          expected_provider_payment_id: row.provider_payment_id,
          expected_order_id: row.provider_order_id,
          expected_currency: row.currency,
          received_provider: provider.provider,
          received_provider_payment_id: provider.providerPaymentId,
          received_order_id: provider.merchantOrderId,
          received_currency: provider.currency,
        },
        signatureVerified: true,
      });
      await tx.query(
        `INSERT INTO audit_logs (action, entity_type, entity_id, metadata)
         VALUES ($1, 'payment', $2, $3::jsonb)`,
        [
          PAYMENT_EVENT.VALIDATION_MISMATCH,
          row.id,
          JSON.stringify({ field: mismatch, provider: provider.provider }),
        ],
      );
      // Record everything, change nothing. An operator decides.
      return { row, applied: false, rejected: mismatch };
    }

    // The amount the provider is collecting must be the amount we asked for. A
    // provider payload is not user input, but it is still not our number, and
    // a mismatch here is the difference between a ₦168,000 order and a ₦1 one.
    // `amountKobo` is null when the provider sent something that is not usable
    // as money at all, which is a mismatch of the most serious kind.
    const expected = koboFromDb(row.amount_kobo);
    const actual = provider.amountKobo;
    if (actual !== expected) {
      await recordPaymentEvent(tx, {
        paymentId: row.id,
        eventId: `${provider.providerPaymentId}:mismatch:${actual ?? 'unreadable'}`,
        eventType: PAYMENT_EVENT.AMOUNT_MISMATCH,
        status: provider.status,
        statusCode: provider.statusCode,
        payload: { expected_kobo: expected, provider_amount: provider.providerAmount },
        signatureVerified: true,
      });
      await tx.query(
        `INSERT INTO audit_logs (action, entity_type, entity_id, metadata)
         VALUES ('payment.amount_mismatch', 'payment', $1, $2::jsonb)`,
        [row.id, JSON.stringify({ expected_kobo: expected, provider_amount_kobo: actual })],
      );
      // Record everything, change nothing. An operator decides.
      return { row, applied: false, rejected: 'amount' };
    }

    const updated = await tx.queryOne<PaymentRow>(
      `UPDATE payments
          SET provider_payment_id = COALESCE($2, provider_payment_id),
              payment_method_id = COALESCE($3, payment_method_id),
              payment_method_flow = COALESCE($4, payment_method_flow),
              state = $5,
              provider_status = $6,
              provider_status_code = $7,
              provider_status_detail = $8,
              redirect_url = COALESCE($9, redirect_url),
              bank_transfer = COALESCE($10::jsonb, bank_transfer),
              updated_at = now()
        WHERE id = $1
        RETURNING ${PAYMENT_COLUMNS}`,
      [
        row.id,
        provider.providerPaymentId,
        provider.paymentMethodId,
        provider.paymentMethodFlow,
        canTransitionPayment(row.state, target) ? target : row.state,
        provider.status,
        provider.statusCode,
        provider.statusDetail,
        provider.redirectUrl,
        bankTransfer ? JSON.stringify(bankTransfer) : null,
      ],
    );

    await applyToOrder(tx, order, updated, provider);
    return { row: updated, applied: true, rejected: null };
  });
}

/**
 * The provider's classification → ours.
 *
 * `bank_transfer` present would mean the provider has issued account
 * details and the money has not moved yet. Paystack's standard checkout
 * never returns those, so no Paystack payment is AWAITING_TRANSFER — and
 * inventing a state out of a field the provider does not send is how a
 * customer gets shown bank details nobody issued.
 */
function resolveState(outcome: ProviderPayment['outcome'], hasBankTransfer: boolean): PaymentState {
  switch (outcome) {
    case 'paid':
      return 'PAID';
    case 'failed':
      return 'FAILED';
    case 'pending':
      return hasBankTransfer ? 'AWAITING_TRANSFER' : 'PROCESSING';
    case 'unknown':
      // A status Paystack has added since this was written. Leaving the payment
      // where it is, and recording the event, beats guessing in either
      // direction — guessing PAID gives away stock, guessing FAILED loses a
      // sale. The event row is what an operator reads.
      return 'PROCESSING';
  }
}

/**
 * Mirror the payment's state onto the order, and settle the stock.
 *
 * Reservations are held through FAILED on purpose: the customer may retry
 * within the unpaid-order TTL, and releasing the units only to find them gone
 * on the second attempt is a worse outcome than holding them for a day. The
 * expiry sweep releases them.
 */
async function applyToOrder(
  tx: Tx,
  order: OrderPaymentRow,
  payment: PaymentRow,
  provider: ProviderPayment,
): Promise<void> {
  const current = await tx.queryOne<{ payment_state: PaymentState; fulfilment_state: string }>(
    `SELECT payment_state, fulfilment_state FROM orders WHERE id = $1 FOR UPDATE`,
    [order.id],
  );

  if (current.payment_state === payment.state) return;
  if (!canTransitionPayment(current.payment_state, payment.state)) return;

  // Which message this transition owes the customer, decided alongside the
  // transition itself so the two cannot drift. `PROCESSING` owes nothing: an
  // email saying "your payment is being processed" arrives while the customer
  // is still looking at the page that says so.
  let template: EmailTemplate | null = null;

  switch (payment.state) {
    case 'PAID': {
      await tx.query(
        `UPDATE orders
            SET payment_state = 'PAID',
                paid_at = COALESCE(paid_at, now()),
                fulfilment_state = CASE WHEN fulfilment_state = 'UNFULFILLED'
                                        THEN 'CONFIRMED'::fulfilment_state
                                        ELSE fulfilment_state END,
                updated_at = now()
          WHERE id = $1`,
        [order.id],
      );
      await commitStock(tx, order.id);
      await recordOrderEvent(tx, order.id, ORDER_PAYMENT_EVENT.SUCCEEDED, current.payment_state, 'PAID', {
        provider: provider.provider,
        provider_payment_id: provider.providerPaymentId,
        payment_method_id: provider.paymentMethodId,
      });
      template = EMAIL_TEMPLATE.PAYMENT_SUCCEEDED;
      break;
    }
    case 'FAILED': {
      await tx.query(
        `UPDATE orders SET payment_state = 'FAILED', updated_at = now() WHERE id = $1`,
        [order.id],
      );
      await recordOrderEvent(tx, order.id, ORDER_PAYMENT_EVENT.FAILED, current.payment_state, 'FAILED', {
        provider: provider.provider,
        provider_payment_id: provider.providerPaymentId,
        status_detail: provider.statusDetail,
      });
      template = EMAIL_TEMPLATE.PAYMENT_FAILED;
      break;
    }
    case 'AWAITING_TRANSFER': {
      await tx.query(
        `UPDATE orders SET payment_state = 'AWAITING_TRANSFER', updated_at = now() WHERE id = $1`,
        [order.id],
      );
      await recordOrderEvent(
        tx,
        order.id,
        ORDER_PAYMENT_EVENT.AWAITING_TRANSFER,
        current.payment_state,
        'AWAITING_TRANSFER',
        { provider: provider.provider, provider_payment_id: provider.providerPaymentId },
      );
      template = EMAIL_TEMPLATE.AWAITING_TRANSFER;
      break;
    }
    case 'PROCESSING': {
      await tx.query(
        `UPDATE orders SET payment_state = 'PROCESSING', updated_at = now() WHERE id = $1`,
        [order.id],
      );
      await recordOrderEvent(
        tx,
        order.id,
        ORDER_PAYMENT_EVENT.STARTED,
        current.payment_state,
        'PROCESSING',
        { provider: provider.provider, provider_payment_id: provider.providerPaymentId },
      );
      break;
    }
    default:
      break;
  }

  if (template === null) return;

  // Queued inside this transaction, so the message shares the fate of the
  // state change that owes it. The two guards at the top of this function are
  // what keep it to one: Paystack retries webhooks, and a repeat arrives
  // with the order already in the target state and returns long before here.
  //
  // Read back through `tx` — the UPDATE above is not visible outside it yet,
  // and an email built from the pre-transition row would state the old status.
  const view = await findOrder(order.order_number, tx);
  if (view === null) return;

  await queueOrderEmail(template, view, {
    exec: tx,
    extras: { transferDeadline: payment.expires_at },
  });
}

/** Reservations become real decrements, once, when the money lands. */
async function commitStock(tx: Tx, orderId: string): Promise<void> {
  const lines = await tx.query<{ inventory_id: string; quantity: number }>(
    `SELECT i.id AS inventory_id, oi.quantity
       FROM order_items oi
       JOIN inventory i
         ON i.product_id = oi.product_id
        AND i.variant_id IS NOT DISTINCT FROM oi.variant_id
      WHERE oi.order_id = $1`,
    [orderId],
  );

  for (const line of lines) {
    const [committed] = await tx.query<{ shortfall: number }>(
      `SELECT commit_stock($1, $2) AS shortfall`,
      [line.inventory_id, line.quantity],
    );
    const shortfall = committed?.shortfall ?? 0;

    await tx.query(
      `INSERT INTO inventory_movements (inventory_id, delta, reason, order_id, note)
       VALUES ($1, $2, 'SALE', $3, $4)`,
      [
        line.inventory_id,
        -line.quantity,
        orderId,
        shortfall > 0 ? `Payment confirmed; ${shortfall} oversold` : 'Payment confirmed',
      ],
    );

    if (shortfall > 0) {
      // The customer has paid for units we no longer hold — almost always an
      // order whose reservation the expiry sweep released before a slow bank
      // transfer settled. Refusing the payment is not an option; somebody has
      // to restock or refund, and they cannot do either without being told.
      await tx.query(
        `INSERT INTO audit_logs (action, entity_type, entity_id, metadata)
         VALUES ('inventory.oversold', 'order', $1, $2)`,
        [
          orderId,
          JSON.stringify({
            inventory_id: line.inventory_id,
            ordered: line.quantity,
            shortfall,
          }),
        ],
      );
      await recordOrderEvent(tx, orderId, 'inventory.oversold', null, null, {
        inventory_id: line.inventory_id,
        shortfall,
      });
    }
  }
}

/**
 * The provider refused to open the payment. Close the reservation so a retry
 * can open a new one.
 *
 * Only ever called where the provider gave an *answer*. A transport failure is
 * not an answer and must not come through here: failing a reservation whose
 * POST may have created a payment is how a real payment becomes an orphan.
 */
async function failReservation(
  reservation: PaymentRow,
  detail: string,
  statusCode: string | null,
  payload: Record<string, unknown>,
): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE payments
          SET state = 'FAILED',
              provider_status_detail = $2,
              provider_status_code = $3,
              updated_at = now()
        WHERE id = $1 AND state = 'PENDING'`,
      [reservation.id, detail.slice(0, 500), statusCode],
    );
    await recordPaymentEvent(tx, {
      paymentId: reservation.id,
      eventId: `${reservation.provider_order_id}:create_failed:${randomUUID()}`,
      eventType: PAYMENT_EVENT.FAILED_TO_CREATE,
      status: null,
      statusCode,
      payload,
      signatureVerified: true,
    });
  });
}

/** `failReservation` for a Paystack API refusal. */
async function failPaystackReservation(
  reservation: PaymentRow,
  error: PaystackApiError,
): Promise<void> {
  await failReservation(
    reservation,
    error.message,
    String(error.status),
    { status: error.status },
  );
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export type NotificationOutcome =
  | { ok: true; status: 200; note: string }
  | { ok: false; status: 400 | 401 | 404 | 503; note: string };

export interface NotificationInput {
  /** The body exactly as received. Parsing it before verifying would break the HMAC. */
  rawBody: string;
  /** The `x-paystack-signature` header, as received. */
  signature: string | null;
}

/** The order row every recording path needs, by payment row id. */
async function orderForPayment(orderId: string): Promise<OrderPaymentRow> {
  return queryOne<OrderPaymentRow>(
    `SELECT o.id, o.order_number, o.payment_state, o.total_kobo, o.currency,
            o.contact_name, o.contact_phone,
            COALESCE(o.guest_email, u.email) AS contact_email
       FROM orders o LEFT JOIN users u ON u.id = o.user_id
      WHERE o.id = $1`,
    [orderId],
  );
}

/**
 * Handle one Paystack webhook event.
 *
 * Order matters and is not negotiable: verify the HMAC-SHA512 signature over
 * the raw bytes, then parse, then confirm with Paystack directly, then
 * record. `payment_events` is written inside the same transaction as the
 * state change, so a 200 is only ever returned for work that is durably
 * committed — a provider is entitled to retry anything else.
 *
 * Even a correctly signed `charge.success` body is not taken at face value
 * for the amount: the handler re-reads the transaction through the
 * authenticated verify endpoint and records *that*. The webhook is the
 * prompt; the verify call is the evidence. That is what makes a replayed or
 * truncated webhook harmless.
 */
export async function handleNotification(input: NotificationInput): Promise<NotificationOutcome> {
  if (!paystackConfig().configured) {
    return { ok: false, status: 503, note: 'Paystack is not configured on this server.' };
  }

  if (!verifyPaystackSignature(input.rawBody, input.signature)) {
    // No detail in the response. An attacker probing the HMAC learns nothing
    // from us about why their forgery failed.
    return { ok: false, status: 401, note: 'Signature verification failed.' };
  }

  let body: { event?: unknown; data?: unknown };
  try {
    body = JSON.parse(input.rawBody) as typeof body;
  } catch {
    return { ok: false, status: 400, note: 'Unrecognised notification body.' };
  }

  const event = typeof body.event === 'string' ? body.event : '';

  // Wallet events. The routing peek at the body only decides WHERE the
  // event goes; each wallet handler re-verifies everything it acts on
  // through Paystack's authenticated endpoints before moving money.
  if (event === 'dedicatedaccount.assign.success' || event.startsWith('transfer.')) {
    const { handleWalletNotification } = await import('./wallet');
    const outcome = await handleWalletNotification(event, body.data);
    return outcome.ok
      ? { ok: true, status: 200, note: outcome.note }
      : { ok: false, status: outcome.status, note: outcome.note };
  }

  if (event.startsWith('refund.')) {
    const outcome = await handleRefundNotification(body.data);
    return outcome.ok
      ? { ok: true, status: 200, note: outcome.note }
      : { ok: false, status: outcome.status === 400 ? 400 : 404, note: outcome.note };
  }

  if (!event.startsWith('charge.')) {
    // Subscription, transfer and dispute events are not ours to act on. A
    // 200 tells Paystack the event was received and understood as not ours.
    return { ok: true, status: 200, note: `Ignored event ${event || '(unnamed)'}.` };
  }

  const data = (body.data ?? {}) as {
    reference?: unknown;
    id?: unknown;
    channel?: unknown;
    authorization?: { channel?: unknown } | null;
    metadata?: { purpose?: unknown } | null;
  };
  const reference = typeof data.reference === 'string' ? data.reference : null;
  if (reference === null) {
    return { ok: false, status: 400, note: 'Unrecognised notification body.' };
  }

  // Wallet charges are not order payments: a checkout top-up carries the
  // metadata we set at initialize, and a transfer to a dedicated account
  // arrives on the dedicated_nuban channel. Both are credited by the wallet
  // handler, which verifies the transaction itself before crediting.
  const isWalletTopUp = data.metadata?.purpose === 'wallet_topup';
  const isDvaCharge =
    data.channel === 'dedicated_nuban' || data.authorization?.channel === 'dedicated_nuban';
  if (isWalletTopUp || isDvaCharge) {
    const { creditWalletCharge } = await import('./wallet');
    const outcome = await creditWalletCharge(reference);
    return outcome.ok
      ? { ok: true, status: 200, note: outcome.note }
      : { ok: false, status: outcome.status, note: outcome.note };
  }

  return reconcilePaystackPayment(reference, 'notification');
}

/** Which path asked for a Paystack transaction to be re-read. */
export type PaystackReconcileSource = 'notification' | 'reconcile';

/**
 * Read a transaction from Paystack by reference and record what it says.
 *
 * The one entry point for "a Paystack payment may have changed": the webhook
 * handler calls it with a reference it was given, and an operator calls it
 * through `npm run task:reconcile-paystack-payment`. Both are the same
 * operation, because in both cases the *provider's* authenticated answer is
 * the evidence and the caller's reference is only a pointer.
 */
export async function reconcilePaystackPayment(
  reference: string,
  source: PaystackReconcileSource,
): Promise<NotificationOutcome> {
  if (!paystackConfig().configured) {
    return { ok: false, status: 503, note: 'Paystack is not configured on this server.' };
  }

  let transaction;
  try {
    transaction = await verifyTransaction(reference);
  } catch (error) {
    if (error instanceof PaystackApiError && error.isNotFound) {
      return { ok: false, status: 404, note: 'No such transaction at Paystack.' };
    }
    if (error instanceof PaystackApiError || error instanceof PaystackTransportError) {
      // We could not ask. 503 keeps the provider's retries coming, which is
      // exactly what we want: the next one may find the API healthy.
      console.warn(`[paystack] could not verify transaction: ${error.message}`);
      return { ok: false, status: 503, note: 'Could not reach Paystack to confirm the payment.' };
    }
    throw error;
  }

  const provider = normalisePaystackPayment(transaction);

  const row = await queryMaybe<PaymentRow>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments
      WHERE provider = 'paystack' AND (provider_order_id = $1 OR provider_payment_id = $2)
      ORDER BY (provider_order_id = $1) DESC LIMIT 1`,
    [reference, provider.providerPaymentId],
  );

  if (!row) {
    return { ok: false, status: 404, note: 'No matching payment.' };
  }

  const order = await orderForPayment(row.order_id);

  const recorded = await recordProviderPayment(
    row,
    order,
    provider,
    source === 'notification' ? PAYMENT_EVENT.NOTIFICATION : PAYMENT_EVENT.POLLED,
    source === 'notification' ? provider.eventKey : `${provider.eventKey}:reconcile`,
  );

  return recordedOutcome(recorded, provider, order);
}

// ---------------------------------------------------------------------------
// Reading and refreshing
// ---------------------------------------------------------------------------

/** The honest note for a recording that may have been refused. */
function recordedOutcome(
  recorded: RecordOutcome,
  provider: ProviderPayment,
  order: OrderPaymentRow,
): NotificationOutcome {
  if (!recorded.applied) {
    // Recorded as evidence, deliberately not applied. A 200 rather than a
    // retry: the provider repeating itself cannot change the mismatch, and the
    // event and audit rows are what an operator needs. The note is the record.
    console.warn(
      `[payments] notification for ${order.order_number} not applied: ${recorded.rejected} mismatch`,
    );
    return {
      ok: true,
      status: 200,
      note: `Recorded but not applied (${recorded.rejected} mismatch) for ${order.order_number}.`,
    };
  }
  return { ok: true, status: 200, note: `Recorded ${provider.status} for ${order.order_number}.` };
}

/** The latest payment attempt for an order, or null if none was ever opened. */
export async function latestPayment(orderNumber: string): Promise<PaymentView | null> {
  const row = await queryMaybe<PaymentRow>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments
      WHERE order_id = (SELECT id FROM orders WHERE order_number = $1)
      ORDER BY attempt DESC LIMIT 1`,
    [orderNumber],
  );
  return row ? toView(row, orderNumber) : null;
}

/**
 * Whether the provider actually answered.
 *
 * The distinction matters to exactly one caller. A customer's order page wants
 * the best answer available and never an error, so a provider outage should
 * quietly show the last state we recorded. The expiry sweep wants the
 * opposite: an outage means it did not get to ask, and cancelling an order on
 * the strength of an answer it never received is the guess the ask was meant
 * to replace.
 */
export interface PaymentRefreshOutcome {
  /** False when Paystack could not be reached or is not configured. */
  answered: boolean;
  /** The best state known, provider-confirmed or last-recorded. Null: no payment. */
  payment: PaymentView | null;
}

/**
 * Ask Paystack what actually happened, and record the answer.
 *
 * This is what the return-from-redirect page calls. The browser arriving back
 * at our callback URL is not evidence of anything — the customer can type that
 * URL — so the page that greets them is backed by an outbound verify call we
 * made ourselves, keyed by the reference we chose before the customer left.
 */
async function refreshPayment(
  orderNumber: string,
  expectedPaymentId?: string,
): Promise<PaymentRefreshOutcome> {
  // A return capability is tied to one reservation. Never silently follow it
  // to a newer attempt if the customer has since retried payment.
  const row = expectedPaymentId
    ? await queryMaybe<PaymentRow>(
        `SELECT ${PAYMENT_COLUMNS} FROM payments
          WHERE order_id = (SELECT id FROM orders WHERE order_number = $1)
            AND id = $2
          LIMIT 1`,
        [orderNumber, expectedPaymentId],
      )
    : await queryMaybe<PaymentRow>(
        `SELECT ${PAYMENT_COLUMNS} FROM payments
          WHERE order_id = (SELECT id FROM orders WHERE order_number = $1)
          ORDER BY attempt DESC LIMIT 1`,
        [orderNumber],
      );
  if (!row) return { answered: true, payment: null };
  // A row from before the provider switch can never be read back from
  // Paystack. Never an answer, so the expiry sweep leaves the order alone
  // rather than inferring failure.
  if (row.provider !== 'paystack') return { answered: false, payment: toView(row, orderNumber) };
  // Nothing to ask about: no redirect means the initialize never landed, so
  // there is no transaction under this reference to verify.
  if (!row.redirect_url && !row.provider_payment_id) {
    return { answered: false, payment: toView(row, orderNumber) };
  }
  // Settled states never change behind our back; spending a provider call on
  // one is pure latency for the customer staring at the page.
  if (!LIVE_STATES.includes(row.state)) return { answered: true, payment: toView(row, orderNumber) };

  const order = await orderForPayment(row.order_id);

  try {
    const transaction = await verifyTransaction(row.provider_order_id);
    const provider = normalisePaystackPayment(transaction);
    const recorded = await recordProviderPayment(
      row,
      order,
      provider,
      PAYMENT_EVENT.POLLED,
      `${provider.eventKey}:poll`,
    );
    // A payload we refused to apply is not an answer either. Something is
    // wrong enough that an operator has to look, and releasing the stock
    // underneath them would be the worst available guess.
    return { answered: recorded.applied, payment: toView(recorded.row, orderNumber) };
  } catch (error) {
    if (
      error instanceof PaystackApiError ||
      error instanceof PaystackTransportError ||
      error instanceof PaystackNotConfiguredError
    ) {
      return { answered: false, payment: toView(row, orderNumber) };
    }
    throw error;
  }
}

/**
 * Where this payment's customer may be sent, or null.
 *
 * The stored `redirect_url` is validated on the way in; this is the second
 * check, at the moment of use, because a redirect is the one place where a
 * provider field becomes an instruction to the customer's browser. For
 * Paystack the target must be HTTPS on Paystack's own checkout host —
 * anything else is not a page we opened.
 */
export function paymentRedirectTarget(payment: PaymentView): string | null {
  const value = payment.redirectUrl;
  if (!value) return null;
  return isPaystackCheckoutUrl(value) ? value : null;
}

/**
 * The state of an order's payment, confirmed with Paystack where possible.
 *
 * A provider that is down must not turn the customer's order page into an
 * error page, so a failed lookup falls back to the state we last recorded,
 * which is honest about what we know.
 */
export async function refreshPaymentStatusFromProvider(
  orderNumber: string,
  expectedPaymentId?: string,
): Promise<PaymentRefreshOutcome> {
  return refreshPayment(orderNumber, expectedPaymentId);
}

/** Compatibility wrapper for callers that only need the last recorded view. */
export async function refreshPaymentFromProvider(
  orderNumber: string,
  expectedPaymentId?: string,
): Promise<PaymentView | null> {
  return (await refreshPaymentStatusFromProvider(orderNumber, expectedPaymentId)).payment;
}

/**
 * Expire unpaid orders whose window has closed, releasing their stock.
 *
 * Called by the sweep script rather than on a request path: a customer loading
 * a page should not be paying the latency cost of other people's abandoned
 * carts.
 */
export interface ExpirySweepResult {
  /** Orders examined — old enough to be candidates. */
  scanned: number;
  /** Orders expired and their stock released. */
  expired: number;
  /** Candidates the provider turned out to have already collected. */
  rescued: number;
  /**
   * Candidates left alone: the provider could not be reached, answered with a
   * payload we refused to apply, or holds a creation whose outcome is unknown.
   * All three mean this sweep has no opinion about the order.
   */
  skipped: number;
  /** Candidates that raised an unexpected error and were left untouched. */
  failed: number;
}

/**
 * Release the stock held by orders nobody is going to pay for.
 *
 * Driven from `orders`, not from `payments`, and that is the whole point of
 * the rewrite. The previous version joined the two, so it could only ever see
 * customers who got as far as pressing Pay. An order abandoned on the checkout
 * page — the ordinary case — has no payment row, held its reservation, and was
 * swept by nothing at all. On this database that had already taken a product's
 * entire stock out of sale.
 *
 * Nothing here is expired without asking Paystack first when there is something
 * to ask about. A sweep is an inference from silence, and silence is exactly
 * what a lost notification also looks like.
 */
export async function expireStalePayments(now: Date = new Date()): Promise<ExpirySweepResult> {
  const { unpaidOrderTtlHours, bankTransferTtlHours } = commerceConfig();
  const cutoff = new Date(now.getTime() - unpaidOrderTtlHours * 3_600_000);
  const transferCutoff = new Date(now.getTime() - bankTransferTtlHours * 3_600_000);

  const candidates = await query<{
    id: string;
    order_number: string;
    provider_payment_id: string | null;
    has_redirect: boolean;
    ambiguous: boolean;
  }>(
    `SELECT o.id, o.order_number, p.provider_payment_id,
            (p.redirect_url IS NOT NULL) AS has_redirect,
            COALESCE(p.ambiguous, false) AS ambiguous
       FROM orders o
       LEFT JOIN LATERAL (
         SELECT provider_payment_id, redirect_url, expires_at,
                -- A creation POST that went out and was never answered. While
                -- this marker exists the payment may be real at the provider,
                -- so the order is not ours to cancel: releasing its stock
                -- could oversell goods a customer has already paid for.
                EXISTS (
                  SELECT 1 FROM payment_events pe
                   WHERE pe.payment_id = payments.id
                     AND pe.event_type = $5
                ) AS ambiguous
           FROM payments
          WHERE order_id = o.id AND state = ANY($1::payment_state[])
          ORDER BY attempt DESC
          LIMIT 1
       ) p ON true
      WHERE o.payment_state = ANY($1::payment_state[])
        AND o.placed_at < CASE WHEN o.payment_state = 'AWAITING_TRANSFER'
                                THEN $3::timestamptz ELSE $2::timestamptz END
        -- A provider-issued window outranks our own TTL: while it is in the
        -- future the customer can still walk into a bank and pay, so the stock
        -- is genuinely spoken for. Nothing writes expires_at yet - no Paystack
        -- response field has been verified as carrying one — so this is
        -- currently always NULL and the TTL governs. It is honoured here so
        -- that recording one later needs no change to the sweep.
        AND (p.expires_at IS NULL OR p.expires_at < $4::timestamptz)`,
    [LIVE_STATES, cutoff, transferCutoff, now, PAYMENT_EVENT.CREATE_AMBIGUOUS],
  );

  const result: ExpirySweepResult = {
    scanned: candidates.length,
    expired: 0,
    rescued: 0,
    skipped: 0,
    failed: 0,
  };

  for (const candidate of candidates) {
    // Per candidate, so one unhappy order cannot stop the batch. A sweep that
    // aborts on its first problem is a sweep that silently stops releasing
    // stock for every order behind that one.
    try {
      if (candidate.ambiguous) {
        // Left for reconciliation, deliberately and indefinitely. The operator
        // procedure is in the Paystack dashboard: find the transaction by its reference
        // and run the reconcile task, or cancel the order in admin if the
        // provider has no transaction for it.
        console.warn(
          `[expiry] order ${candidate.order_number} has a payment creation of unknown outcome; left for reconciliation`,
        );
        result.skipped += 1;
        continue;
      }

      // Ask before assuming, whenever the attempt actually reached
      // Paystack. A transaction id is NOT the test for that: Paystack's
      // initialize returns none — the id only exists once a verify or
      // webhook records it — so a paid-but-unwebhooked attempt has a
      // redirect and no id, and asking by reference is the only rescue it
      // will ever get. A notification that never arrived is the one failure
      // this sweep would otherwise convert into a cancelled order the
      // customer has already paid for.
      if (candidate.provider_payment_id || candidate.has_redirect) {
        const refreshed = await refreshPayment(candidate.order_number);
        if (refreshed.payment && paymentMoneyArrived(refreshed.payment.state)) {
          result.rescued += 1;
          continue;
        }
        if (!refreshed.answered) {
          // Paystack did not answer, so this sweep has no opinion about this
          // order. It waits for the next one.
          result.skipped += 1;
          continue;
        }
      }

      const done = await withTransaction(async (tx) => {
        const [order] = await tx.query<{ payment_state: PaymentState }>(
          `SELECT payment_state FROM orders WHERE id = $1 FOR UPDATE`,
          [candidate.id],
        );
        // Re-read under the lock: a webhook may have landed while we were asking.
        if (!order || !LIVE_STATES.includes(order.payment_state)) return false;

        await tx.query(
          `UPDATE payments SET state = 'EXPIRED', updated_at = now()
            WHERE order_id = $1 AND state = ANY($2::payment_state[])`,
          [candidate.id, LIVE_STATES],
        );
        await tx.query(
          `UPDATE orders SET payment_state = 'EXPIRED', updated_at = now()
            WHERE id = $1 AND payment_state <> 'PAID'`,
          [candidate.id],
        );
        await releaseStock(tx, candidate.id);
        await recordOrderEvent(tx, candidate.id, 'payment.expired', order.payment_state, 'EXPIRED', {
          unpaid_ttl_hours: unpaidOrderTtlHours,
          bank_transfer_ttl_hours: bankTransferTtlHours,
        });

        // The customer is told. Their stock has just been released and their
        // order number closed, and finding that out by returning to a dead
        // payment link days later is the worst version of this.
        //
        // `reason` rather than a separate template: the order genuinely is
        // cancelled, and the cancellation email's copy is accurate — but
        // "because you were charged nothing and the window elapsed" is the
        // part that stops it reading as an unexplained cancellation.
        const view = await findOrder(candidate.order_number, tx);
        if (view !== null) {
          await queueOrderEmail(EMAIL_TEMPLATE.ORDER_CANCELLED, view, {
            exec: tx,
            extras: {
              reason:
                'Payment was not completed in time, so this order was closed and the ' +
                'items returned to stock. You were not charged. You are welcome to ' +
                'order again at any time.',
            },
          });
        }
        return true;
      });

        if (done) result.expired += 1;
    } catch (error) {
      result.failed += 1;
      console.error(`[expiry] order ${candidate.order_number} could not be swept:`, error);
    }
  }

  return result;
}

/** The mirror of the reservation taken at checkout. Safe to run once per order. */
async function releaseStock(tx: Tx, orderId: string): Promise<void> {
  const lines = await tx.query<{ inventory_id: string; quantity: number }>(
    `SELECT i.id AS inventory_id, oi.quantity
       FROM order_items oi
       JOIN inventory i
         ON i.product_id = oi.product_id
        AND i.variant_id IS NOT DISTINCT FROM oi.variant_id
      WHERE oi.order_id = $1`,
    [orderId],
  );
  for (const line of lines) {
    await tx.query(`SELECT release_stock($1, $2)`, [line.inventory_id, line.quantity]);
  }
}
