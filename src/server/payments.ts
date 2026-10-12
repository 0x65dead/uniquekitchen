/**
 * Payment orchestration: the bridge between the payment providers and our tables.
 *
 * Two providers are supported and they never mix. `payments.provider` records
 * which one opened each attempt, and every later decision about that payment —
 * which client to ask, which signature to verify, which refund API may touch
 * it — is routed from that column rather than from whatever the server happens
 * to be configured with now. A deployment that switches providers therefore
 * leaves its in-flight payments reconcilable instead of orphaned.
 *
 * Provider payloads are adapted into one internal shape, `ProviderPayment`,
 * before any of this code reads them (see `dlocal/provider-payment.ts`). That
 * is what keeps the rules below written once rather than once per provider.
 *
 * Three rules shape everything here.
 *
 * 1. **The order exists before the payment.** A customer who abandons, fails,
 *    or retries still has `UK-23092026-4` to quote at us. Nothing in this file
 *    ever creates an order; it only attaches money to one that already exists.
 *
 * 2. **The provider decides whether money arrived, and we ask it directly.**
 *    Never the browser. `/pay` returns the customer to a page that reads our
 *    own row, and that row only moves on a signed notification or an outbound
 *    status call we made ourselves.
 *
 * 3. **The reservation row is written before the provider call.** If the POST
 *    times out we still know the idempotency key we used, so the recovery path
 *    is a lookup rather than a re-send. Re-sending is how customers get charged
 *    twice.
 */

import { randomUUID } from 'node:crypto';

import {
  appConfig,
  commerceConfig,
  dlocalConfig,
  dlocalGoConfig,
  type DlocalEnvironment,
  isTest,
  paymentProviderConfig,
  paymentProviderLabel,
  sessionSecret,
  type PaymentProviderId,
} from '@/lib/config';
import { isPgError, PG_ERROR, query, queryMaybe, queryOne, withTransaction, type Tx } from '@/lib/db';
import { paymentReturnCallbackUrl } from '@/lib/payment-return-token';
import { koboFromDb, MoneyError } from '@/lib/money';
import { ninSchema } from '@/lib/validation';
import {
  canTransitionPayment,
  customerCanActOnPayment,
  customerCanRetryPayment,
  paymentMoneyArrived,
  type PaymentState,
} from '@/lib/order-state';

import {
  DlocalApiError,
  DlocalNotConfiguredError,
  DlocalTransportError,
} from './dlocal/client';
import {
  createPayment,
  findPaymentByOrderId,
  getPayment,
  getPaymentStatus,
  parseNotification,
  type DlocalPayer,
  type DlocalPayment,
} from './dlocal/payments';
import {
  DLOCAL_GO_AMOUNT_TOO_LOW,
  DlocalGoApiError,
  DlocalGoNotConfiguredError,
  DlocalGoTransportError,
} from './dlocal/go-client';
import {
  createGoPayment,
  DlocalGoRequestError,
  getGoPayment,
  goNotificationSchema,
  isGoCheckoutUrl,
  mentionsGoRefund,
  normaliseGoPayment,
  type GoPayer,
  type GoPayment,
} from './dlocal/go-payments';
import { verifyGoNotificationSignature } from './dlocal/go-signature';
import { normaliseStandardPayment, type ProviderPayment } from './dlocal/provider-payment';
import { isRefundNotification } from './dlocal/refunds';
import { verifyNotificationSignature } from './dlocal/signature';
import { recordOrderEvent } from './order-events';
import { recordPaymentEvent } from './payment-events';
import { handleRefundNotification } from './refunds';
import { EMAIL_TEMPLATE, queueOrderEmail, type EmailTemplate } from './notifications';
import { findOrder } from './order-view';

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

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
  /** dLocal's bank-transfer instructions, verbatim. Null for card flows. */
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
  /** dLocal credentials are absent. An honest configuration state, not a bug. */
  | 'NOT_CONFIGURED'
  /** The provider answered, and said no. */
  | 'PROVIDER_ERROR'
  /** The provider did not answer. The attempt is recoverable; do not re-send. */
  | 'PROVIDER_UNREACHABLE'
  /**
   * A creation whose outcome is unknown, on a provider with no documented way
   * to look a payment up by our own key. Re-sending could charge twice, so the
   * attempt waits for an operator. See `docs/DLOCAL-GO.md`.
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
  /**
   * A dLocal payment-method id (`CARD`, `IO`, …). Omitted means dLocal shows
   * the customer every method enabled for Nigeria on its own page.
   */
  paymentMethodId?: string;
  /** Nigeria NIN required by dLocal. Never persisted or logged. */
  nin?: string;
  /**
   * Sandbox only. dLocal reads `description` as a status directive in sandbox,
   * so this is how a test drives a rejection. Ignored in production —
   * `buildCreatePaymentBody` enforces that, not this layer.
   */
  sandboxStatusCode?: string;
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
  /** 'dlocal' | 'dlocal_go'. Text, not an enum, exactly as the column is. */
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
 * The idempotency key we send to dLocal.
 *
 * dLocal's `order_id` identifies exactly one payment — `GET /orders/{order_id}`
 * returns a single `payment_id`, and a second POST with a used key is rejected
 * 307 "Duplicated payment". So a retry needs a distinct key, and the suffix
 * keeps the order number legible in dLocal's dashboard: `UK-23092026-4-R2`.
 */
export function providerOrderIdFor(orderNumber: string, attempt: number): string {
  return attempt <= 1 ? orderNumber : `${orderNumber}-R${attempt}`;
}

/**
 * Neither provider puts an event id in its notification, so there is nothing
 * naturally unique to dedupe on. The payment id alone would be wrong: PENDING
 * and then PAID for one payment are two events, and deduping on `id` would
 * drop the one that matters.
 *
 * Each adapter therefore builds an `eventKey` that changes exactly when the
 * meaning changes — status plus status code for payins, status plus status
 * detail for Go, which returns no code. A redelivery of the same news is a
 * duplicate; a genuine transition is not. dLocal retries a notification up to
 * 12 times over 4 days, and this is what makes those retries free.
 */
export function notificationEventId(payment: ProviderPayment): string {
  return payment.eventKey;
}

/** The provider and environment a new attempt is opened against. */
interface ActiveProvider {
  provider: PaymentProviderId;
  environment: DlocalEnvironment;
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
  if (!isTest() && !ninSchema.safeParse(input.nin ?? '').success) {
    return { ok: false, reason: 'PROVIDER_ERROR', message: 'A valid NIN is required to start a Nigeria payment.' };
  }
  // The provider is chosen explicitly, once, here — never inferred later from
  // whichever credentials happen to be present. A selection that is not usable
  // is reported as "not configured" and nothing falls back to the other
  // provider: see `paymentProviderConfig`.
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

  return completeAttempt(
    reserved.order,
    reserved.payment,
    input,
    { lookupFirst: reserved.lookupFirst, mayCreate: reserved.mayCreate },
    active,
  );
}

type ReserveResult =
  /** A finished payment already exists. Send the customer back to it. */
  | { ok: true; resume: true; order: OrderPaymentRow; payment: PaymentRow }
  /**
   * A reservation that still needs a provider call.
   *
   * `lookupFirst` is true when this key may already have reached dLocal — an
   * earlier request whose POST we lost the answer to, or a concurrent request
   * that is POSTing right now. Asking before sending is what stops a lost
   * response from becoming a second charge.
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
 * pressing Pay at the same instant cannot produce two dLocal payments for one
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
      if (live.provider_payment_id && (live.redirect_url ?? live.bank_transfer)) {
        return { ok: true, resume: true, order, payment: live };
      }
      // (b) Incomplete: a reservation whose provider call never finished.
      //     Complete it with the SAME key, but look the key up first — dLocal
      //     may well have created the payment and only the answer was lost.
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
          input.paymentMethodId ?? null,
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

/**
 * Step two: talk to the provider, then step three: record what it said.
 *
 * Routed from `payments.provider`, not from the current configuration. An
 * attempt opened through one provider is never completed through the other:
 * the key we reserved means something only to the provider it was sent to, and
 * a cross-provider completion would create a second payment for one order.
 */
async function completeAttempt(
  order: OrderPaymentRow,
  reservation: PaymentRow,
  input: StartPaymentInput,
  mode: { lookupFirst: boolean; mayCreate: boolean },
  active: ActiveProvider,
): Promise<StartPaymentResult> {
  if (reservation.provider !== active.provider) {
    // A provider switch with an attempt still open, or a row written by a
    // version of this code we do not recognise. Nothing is sent and nothing is
    // failed: the attempt may be real at the other provider, and only an
    // operator can say.
    return {
      ok: false,
      reason: 'PROVIDER_MISMATCH',
      message:
        `This order already has a payment open with ${paymentProviderLabel(
          reservation.provider === 'dlocal' || reservation.provider === 'dlocal_go'
            ? reservation.provider
            : null,
        )}, and this server now takes payment through ${paymentProviderLabel(active.provider)}. ` +
        'Please contact us with your order number and we will finish it for you.',
    };
  }

  return reservation.provider === 'dlocal_go'
    ? completeGoAttempt(order, reservation, input, mode)
    : completeStandardAttempt(order, reservation, input, mode);
}

/**
 * The payins creation path.
 *
 * The lookup-before-create branch is the whole reason the reservation row is
 * written first. A payment whose POST timed out may well exist at dLocal; we
 * find out by asking for the key, not by sending it again.
 */
async function completeStandardAttempt(
  order: OrderPaymentRow,
  reservation: PaymentRow,
  input: StartPaymentInput,
  mode: { lookupFirst: boolean; mayCreate: boolean },
): Promise<StartPaymentResult> {
  const config = dlocalConfig();
  const base = appConfig().url;

  try {
    let payment: DlocalPayment | null = null;

    // Was this key already used by an attempt that lost its answer?
    if (mode.lookupFirst && reservation.provider_payment_id === null) {
      payment = await recoverExistingPayment(reservation.provider_order_id);
    }

    if (!payment && !mode.mayCreate) {
      // Another request holds this key and is mid-POST. Re-sending would be
      // rejected as a duplicate and would fail a payment that is about to
      // succeed. Telling the customer to look again is the honest answer.
      return {
        ok: false,
        reason: 'PROVIDER_UNREACHABLE',
        message: 'A payment is already being opened for this order. Please refresh in a moment.',
      };
    }

    if (!payment) {
      payment = await createPayment(
        {
          providerOrderId: reservation.provider_order_id,
          amountKobo: koboFromDb(reservation.amount_kobo),
          ...(input.paymentMethodId ? { paymentMethodId: input.paymentMethodId } : {}),
          payer: payerFor(order, input.nin ?? '00000000000'),
          notificationUrl: `${base}/api/webhooks/dlocal`,
          callbackUrl: paymentReturnCallbackUrl(
            base,
            order.order_number,
            order.id,
            reservation.id,
            sessionSecret(),
          ),
          description: `Unique Kitchen order ${order.order_number}`,
          ...(input.sandboxStatusCode ? { sandboxStatusCode: input.sandboxStatusCode } : {}),
        },
        { country: config.country, currency: config.currency, environment: config.environment },
      );
    }

    const stored = await recordProviderPayment(
      reservation,
      order,
      normaliseStandardPayment(payment),
      PAYMENT_EVENT.CREATED,
    );
    if (!stored.applied) return providerPayloadRejected(stored);
    return { ok: true, payment: toView(stored.row, order.order_number), reused: false };
  } catch (error) {
    if (error instanceof DlocalNotConfiguredError) {
      return {
        ok: false,
        reason: 'NOT_CONFIGURED',
        message: 'Online payment is not configured on this server yet.',
      };
    }

    if (error instanceof DlocalTransportError) {
      // Deliberately leaves the reservation PENDING with no provider id. The
      // next press of Pay recovers it by key. Failing it here would orphan a
      // payment that may well have been created at dLocal.
      return {
        ok: false,
        reason: 'PROVIDER_UNREACHABLE',
        message:
          'We could not reach the payment provider. Your order is safe — please try again in a moment.',
      };
    }

    if (error instanceof DlocalApiError) {
      await failStandardReservation(reservation, error);
      return {
        ok: false,
        reason: 'PROVIDER_ERROR',
        message: 'The payment provider declined to start this payment. Please try another method.',
      };
    }

    throw error;
  }
}

/** A timed-out POST may still have created the payment. Ask before re-sending. */
async function recoverExistingPayment(providerOrderId: string): Promise<DlocalPayment | null> {
  try {
    const found = await findPaymentByOrderId(providerOrderId);
    if (!found) return null;
    return await getPayment(found.payment_id);
  } catch (error) {
    // A failed *recovery* must not mask the create path; if dLocal cannot tell
    // us, fall through and let the create attempt speak for itself. A genuine
    // duplicate is rejected 307 rather than charged twice.
    if (error instanceof DlocalApiError || error instanceof DlocalTransportError) return null;
    throw error;
  }
}

function payerFor(order: OrderPaymentRow, nin: string): DlocalPayer {
  return {
    name: order.contact_name?.trim() || 'Unique Kitchen customer',
    email: order.contact_email ?? '',
    // dLocal requires the customer's Nigerian NIN for NG payins. It is supplied
    // only to the provider request and is deliberately not persisted, logged,
    // emailed, or included in payment events.
    document: nin,
    ...(order.contact_phone ? { phone: order.contact_phone } : {}),
    user_reference: order.order_number,
  };
}

/* ------------------------------------------------------------ dLocal Go -- */

/**
 * What a customer is told when a Go creation's outcome is unknown.
 *
 * Deliberately does not say "try again in a moment". For payins that is sound
 * advice — the next press looks the key up. Go documents no lookup by merchant
 * `order_id`, so the next press cannot ask, and inviting it would only produce
 * the same refusal. What the customer needs to know is that their order is
 * safe, that they have not been charged twice, and that somebody is checking.
 */
const GO_AMBIGUOUS_MESSAGE =
  'We could not confirm whether the payment page was opened, so we have stopped rather than risk ' +
  'charging you twice. Your order is safe and nothing has been taken. Please contact us with your ' +
  'order number and we will check with the provider and finish it.';

/**
 * How long a reservation with no provider payment id is assumed to be a POST
 * somebody else is making right now.
 *
 * The window exists because Go gives no way to ask. A reservation in this
 * state is one of two things: a creation another request is in the middle of
 * (a double-tapped Pay, the same order in two tabs), or one whose process died
 * between the reservation committing and the POST going out. The first must
 * not be re-sent — the provider would refuse the duplicate key and this
 * attempt would be left looking unresolvable when it was merely in flight. The
 * second is safe to send, because nothing ever reached the provider.
 *
 * A minute is far longer than the client's own 15-second timeout, so any POST
 * started before the window closes has already finished and recorded its
 * outcome, one way or the other.
 */
const RESERVATION_IN_FLIGHT_MS = 60_000;

/** Has a creation POST for this attempt already gone out with no answer? */
async function hasAmbiguousCreate(paymentId: string): Promise<boolean> {
  const row = await queryMaybe<{ one: number }>(
    `SELECT 1 AS one FROM payment_events
      WHERE payment_id = $1 AND event_type = $2 LIMIT 1`,
    [paymentId, PAYMENT_EVENT.CREATE_AMBIGUOUS],
  );
  return row !== null;
}

/**
 * Record that a creation POST went out and its outcome is unknown.
 *
 * The event id is derived from the attempt key rather than randomised, so a
 * second ambiguous creation on the same attempt is the same row rather than a
 * growing pile. Three things read this marker: the next press of Pay (which
 * refuses to re-send), the expiry sweep (which leaves the order alone), and an
 * operator reading the audit log.
 *
 * The payment row itself is left PENDING with no provider id. That is the
 * honest state: we do not know whether a payment exists.
 */
async function markAmbiguousCreate(reservation: PaymentRow, detail: string): Promise<void> {
  await withTransaction(async (tx) => {
    await recordPaymentEvent(tx, {
      paymentId: reservation.id,
      eventId: `${reservation.provider_order_id}:create_ambiguous`,
      eventType: PAYMENT_EVENT.CREATE_AMBIGUOUS,
      status: null,
      statusCode: null,
      payload: { provider: reservation.provider, detail },
      signatureVerified: true,
    });
    await tx.query(
      `INSERT INTO audit_logs (action, entity_type, entity_id, metadata)
       VALUES ($1, 'payment', $2, $3::jsonb)`,
      [
        PAYMENT_EVENT.CREATE_AMBIGUOUS,
        reservation.id,
        JSON.stringify({
          provider: reservation.provider,
          provider_order_id: reservation.provider_order_id,
          detail,
        }),
      ],
    );
  });
}

/** The payer object Go is sent. The NIN is never persisted, logged or emailed. */
function goPayerFor(order: OrderPaymentRow, nin: string | undefined): GoPayer {
  const document = nin && /^\d{11}$/.test(nin) ? nin : undefined;
  return {
    name: order.contact_name?.trim() || 'Unique Kitchen customer',
    email: order.contact_email ?? '',
    ...(order.contact_phone ? { phone: order.contact_phone } : {}),
    // Nigeria's documented payer document type. Sent only when we actually
    // hold an 11-digit NIN — a placeholder document is worse than none, since
    // it is indistinguishable from a real one in the provider's records.
    ...(document ? { document, document_type: 'NIN' } : {}),
    user_reference: order.order_number,
  };
}

/**
 * The Go creation path.
 *
 * Shaped like the payins one and different in exactly one respect, which is
 * the respect that matters: there is no recovery-by-key. Go has no documented
 * `GET` by merchant `order_id`, so an attempt whose POST went unanswered
 * cannot be resolved by asking, and this function will not send it again.
 * Instead the attempt is marked, the customer is told the truth, and an
 * operator reconciles it with `npm run task:reconcile-go-payment` (see
 * `docs/DLOCAL-GO.md`).
 *
 * The provider's own guard helps here but is not relied upon: a repeated
 * `order_id` is refused with code 5009 rather than charged twice (verified in
 * sandbox), which is why a *deliberate* operator retry is safe.
 */
async function completeGoAttempt(
  order: OrderPaymentRow,
  reservation: PaymentRow,
  input: StartPaymentInput,
  mode: { lookupFirst: boolean; mayCreate: boolean },
): Promise<StartPaymentResult> {
  const config = dlocalGoConfig();
  const base = appConfig().url;

  try {
    // Already has a provider payment: there is nothing to create, and creating
    // anything would be a second payment for one order. Ask what it is doing.
    //
    // The read has its own error handling, deliberately not the shared one
    // below. A provider that cannot answer a question about a payment it
    // already issued tells us nothing about that payment, and the shared
    // handler would close the attempt as refused — after which no later
    // notification could ever mark it paid, because the state machine has no
    // FAILED -> PAID edge. A customer charged for an order stuck at FAILED is
    // the worst outcome available here, so this path changes nothing.
    if (reservation.provider_payment_id !== null) {
      let existing;
      try {
        existing = await getGoPayment(reservation.provider_payment_id);
      } catch (error) {
        if (
          error instanceof DlocalGoApiError ||
          error instanceof DlocalGoTransportError ||
          error instanceof DlocalGoRequestError
        ) {
          console.warn(
            `[dlocal_go] could not read payment ${reservation.provider_payment_id} for ${order.order_number}: ${error.message}`,
          );
          return {
            ok: false,
            reason: 'PROVIDER_UNREACHABLE',
            message:
              'We could not reach the payment provider to pick your payment back up. Your order is ' +
              'safe — please try again in a moment.',
          };
        }
        throw error;
      }

      const stored = await recordGoPayment(reservation, order, existing, PAYMENT_EVENT.POLLED);
      if (!stored.applied) return providerPayloadRejected(stored);
      return { ok: true, payment: toView(stored.row, order.order_number), reused: true };
    }

    if (await hasAmbiguousCreate(reservation.id)) {
      return { ok: false, reason: 'PROVIDER_AMBIGUOUS', message: GO_AMBIGUOUS_MESSAGE };
    }

    const inFlight =
      Date.now() - new Date(reservation.created_at).getTime() < RESERVATION_IN_FLIGHT_MS;

    if (!mode.mayCreate || (mode.lookupFirst && inFlight)) {
      // Another request holds this key and is mid-POST. Re-sending would be
      // refused as a duplicate and would leave this attempt looking
      // unresolvable while the other one is about to succeed. Telling the
      // customer to look again is the honest answer.
      return {
        ok: false,
        reason: 'PROVIDER_UNREACHABLE',
        message: 'A payment is already being opened for this order. Please refresh in a moment.',
      };
    }

    const payment = await createGoPayment(
      {
        providerOrderId: reservation.provider_order_id,
        // The authoritative amount: the reservation row, which was written
        // from the order total. Never anything the browser sent.
        amountKobo: koboFromDb(reservation.amount_kobo),
        payer: goPayerFor(order, input.nin),
        notificationUrl: `${base}/api/webhooks/dlocal`,
        successUrl: paymentReturnCallbackUrl(
          base,
          order.order_number,
          order.id,
          reservation.id,
          sessionSecret(),
        ),
        backUrl: `${base}/orders/${encodeURIComponent(order.order_number)}/pay`,
        description: `Unique Kitchen order ${order.order_number}`,
      },
      { country: config.country, currency: config.currency },
    );

    const stored = await recordGoPayment(reservation, order, payment, PAYMENT_EVENT.CREATED);
    if (!stored.applied) return providerPayloadRejected(stored);
    return { ok: true, payment: toView(stored.row, order.order_number), reused: false };
  } catch (error) {
    if (error instanceof DlocalGoNotConfiguredError) {
      return {
        ok: false,
        reason: 'NOT_CONFIGURED',
        message: 'Online payment is not configured on this server yet.',
      };
    }

    if (error instanceof DlocalGoTransportError) {
      // The POST may have created a payment. Mark it, do not re-send it.
      await markAmbiguousCreate(reservation, error.message);
      return { ok: false, reason: 'PROVIDER_AMBIGUOUS', message: GO_AMBIGUOUS_MESSAGE };
    }

    if (error instanceof DlocalGoApiError) {
      if (error.isDuplicateOrderId) {
        // Positive evidence that a payment exists for this key, and no way to
        // learn its id from the API. Exactly the ambiguous case, reached by a
        // different road: mark it rather than failing a live payment.
        await markAmbiguousCreate(reservation, error.message);
        return { ok: false, reason: 'PROVIDER_AMBIGUOUS', message: GO_AMBIGUOUS_MESSAGE };
      }

      if (error.status >= 500) {
        // A server error in answer to a creation is not an answer about the
        // creation: the payment may have been written before the provider
        // failed to tell us about it. Treated exactly like a timeout.
        await markAmbiguousCreate(reservation, error.message);
        return { ok: false, reason: 'PROVIDER_AMBIGUOUS', message: GO_AMBIGUOUS_MESSAGE };
      }

      // A 4xx is a definite refusal: nothing was created, so the attempt is
      // closed and a retry may open a fresh one.
      await failGoReservation(reservation, error);

      if (error.code === DLOCAL_GO_AMOUNT_TOO_LOW) {
        return {
          ok: false,
          reason: 'PROVIDER_ERROR',
          message:
            'The payment provider will not accept an amount this small. Please contact us with ' +
            'your order number and we will arrange payment another way.',
        };
      }

      return {
        ok: false,
        reason: 'PROVIDER_ERROR',
        message:
          'The payment provider declined to open this payment. Please try again later, or contact ' +
          'us with your order number.',
      };
    }

    if (error instanceof DlocalGoRequestError || error instanceof MoneyError) {
      // Our own request was refused before it was sent — an amount or a key
      // this integration will not transmit. Nothing reached the provider, so
      // the reservation is closed and a retry may open a fresh one.
      await failGoReservation(reservation, error);
      return {
        ok: false,
        reason: 'PROVIDER_ERROR',
        message:
          'We could not open a payment for this order. Please contact us with your order number.',
      };
    }

    throw error;
  }
}

/**
 * A provider answered with a payload that does not match this order.
 *
 * Reported as a provider error rather than as a success with nowhere to go.
 * The evidence is already in `payment_events` and `audit_logs`; what the
 * customer needs is to be told that nothing was charged and that a person will
 * look at it.
 */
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

/** Validate, then record, a Go payment object. */
async function recordGoPayment(
  reservation: PaymentRow,
  order: OrderPaymentRow,
  payment: GoPayment,
  eventType: string,
  eventId?: string,
): Promise<RecordOutcome> {
  const normalised = normaliseGoPayment(payment);

  // A redirect URL is a place we are about to send a customer, so it is
  // checked before it is stored rather than at the moment of use. An
  // unrecognised host is dropped and recorded: the payment itself is still
  // real and must still be tracked, but nobody is sent to it.
  if (normalised.redirectUrl !== null && !isGoCheckoutUrl(normalised.redirectUrl, dlocalGoConfig().checkoutHosts)) {
    console.warn(
      `[dlocal_go] refused a redirect_url outside the checkout domain for payment ${normalised.providerPaymentId}`,
    );
    await withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO audit_logs (action, entity_type, entity_id, metadata)
         VALUES ($1, 'payment', $2, $3::jsonb)`,
        [
          'payment.redirect_rejected',
          reservation.id,
          JSON.stringify({
            provider: 'dlocal_go',
            provider_payment_id: normalised.providerPaymentId,
            // The host only. The full URL carries a checkout token.
            host: safeHost(normalised.redirectUrl),
          }),
        ],
      );
    });
    normalised.redirectUrl = null;
  }

  return recordProviderPayment(reservation, order, normalised, eventType, eventId);
}

/** The host of a URL, for a log line that must not carry the whole URL. */
function safeHost(value: string | null): string | null {
  if (value === null) return null;
  try {
    return new URL(value).host;
  } catch {
    return 'unparseable';
  }
}

// ---------------------------------------------------------------------------
// Recording provider outcomes
// ---------------------------------------------------------------------------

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
 * `bank_transfer` present means the provider has issued account details and
 * the money has not moved yet. Only payins returns those; a Go payment is
 * never AWAITING_TRANSFER because Go returns no transfer instructions, and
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
      // A status dLocal has added since this was written. Leaving the payment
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
  // what keep it to one: dLocal retries notifications, and a repeat arrives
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

/** `failReservation` for a payins API refusal. */
async function failStandardReservation(
  reservation: PaymentRow,
  error: DlocalApiError,
): Promise<void> {
  await failReservation(
    reservation,
    error.message,
    error.code === null ? null : String(error.code),
    { status: error.status, code: error.code, param: error.param },
  );
}

/** `failReservation` for a Go refusal, or for a request we refused to send. */
async function failGoReservation(reservation: PaymentRow, error: Error): Promise<void> {
  const api = error instanceof DlocalGoApiError ? error : null;
  await failReservation(
    reservation,
    error.message,
    api?.code === null || api === null ? null : String(api.code),
    { status: api?.status ?? null, code: api?.code ?? null, kind: error.name },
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
  authorization: string | null;
  date: string | null;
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
 * Handle one provider notification.
 *
 * Order matters and is not negotiable: verify the signature over the raw bytes,
 * then parse, then record, then act. `payment_events` is written inside the
 * same transaction as the state change, so a 200 is only ever returned for work
 * that is durably committed — a provider is entitled to retry anything else.
 *
 * Both providers happen to use the same `Authorization` scheme name
 * (`V2-HMAC-SHA256, Signature: …`) over different constructions, so **which
 * provider sent this cannot be read out of the body or the header**: the body
 * is attacker-controlled, and the scheme name does not distinguish them. The
 * discriminator is which of our secrets verifies the exact bytes. Each
 * configured verifier is tried in turn, and that weakens neither — a forgery
 * still has to be a valid HMAC under a secret only we and the provider hold.
 *
 * Note the ordering trap this avoids. A Go notification body is
 * `{"payment_id":"DP-283"}`, and `isRefundNotification` — correctly, for payins
 * — treats the presence of `payment_id` as the mark of a refund. Forking on
 * provider *before* anything looks at the body is what keeps a Go payment
 * notification from being handed to the refund reconciler.
 */
export async function handleNotification(input: NotificationInput): Promise<NotificationOutcome> {
  const standard = dlocalConfig();
  const go = dlocalGoConfig();

  if (!standard.configured && !go.configured) {
    return { ok: false, status: 503, note: 'No payment provider is configured on this server.' };
  }

  if (
    standard.configured &&
    standard.xLogin !== null &&
    standard.secretKey !== null &&
    // payins signs the `X-Date` header into the digest, so a notification
    // without one cannot be a payins notification.
    input.date
  ) {
    const verified = verifyNotificationSignature({
      authorization: input.authorization,
      date: input.date,
      rawBody: input.rawBody,
      xLogin: standard.xLogin,
      secretKey: standard.secretKey,
    });
    if (verified) return handleStandardNotification(input.rawBody);
  }

  if (go.configured && go.apiKey !== null && go.secretKey !== null) {
    const verified = verifyGoNotificationSignature({
      authorization: input.authorization,
      apiKey: go.apiKey,
      rawBody: input.rawBody,
      secretKey: go.secretKey,
    });
    if (verified) return handleGoNotification(input.rawBody);
  }

  // No detail in the response. An attacker probing the HMAC learns nothing
  // from us about why their forgery failed.
  return { ok: false, status: 401, note: 'Signature verification failed.' };
}

/**
 * A payins notification whose signature has been verified.
 *
 * One endpoint receives both payment and refund notifications, because
 * `notification_url` is per-request and we send the same URL for both. The body
 * is the only discriminator between the two, so it is parsed once — to
 * `unknown` — and forked before either schema sees it.
 *
 * The refund fork must come *first*. A refund notification satisfies
 * `dlocalPaymentSchema` cleanly: it has an `id`, an `amount`, a `currency` and
 * a `status`. Parsing it as a payment would look up the payment whose id is the
 * *refund's* id, and a `SUCCESS` refund would be read as a paid payment —
 * committing stock for money that had just gone back out.
 */
async function handleStandardNotification(rawBody: string): Promise<NotificationOutcome> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400, note: 'Unrecognised notification body.' };
  }

  if (isRefundNotification(parsed)) {
    const outcome = await handleRefundNotification(parsed);
    return outcome.ok
      ? { ok: true, status: 200, note: outcome.note }
      : { ok: false, status: outcome.status === 400 ? 400 : 404, note: outcome.note };
  }

  let payment;
  try {
    payment = parseNotification(parsed);
  } catch {
    return { ok: false, status: 400, note: 'Unrecognised notification body.' };
  }

  const provider = normaliseStandardPayment(payment);

  const row = await queryMaybe<PaymentRow>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments
      WHERE provider = 'dlocal' AND (provider_payment_id = $1 OR provider_order_id = $2)
      ORDER BY (provider_payment_id = $1) DESC LIMIT 1`,
    [provider.providerPaymentId, provider.merchantOrderId ?? ''],
  );

  if (!row) {
    // A signed notification for a payment we have no record of. Genuinely
    // possible in sandbox after a database reset; 404 tells dLocal to stop
    // retrying something we can never reconcile.
    return { ok: false, status: 404, note: 'No matching payment.' };
  }

  const order = await orderForPayment(row.order_id);

  const recorded = await recordProviderPayment(
    row,
    order,
    provider,
    PAYMENT_EVENT.NOTIFICATION,
    notificationEventId(provider),
  );

  return recordedOutcome(recorded, provider, order);
}

/**
 * A Go notification whose signature has been verified.
 *
 * The body carries a payment id and nothing else that is acted on. Even if a
 * future payload carried a status, it would not be read from here: the
 * authenticated `GET /v1/payments/{id}` is authoritative, and a notification is
 * treated as a prompt to go and ask rather than as news. That is what makes a
 * replayed or truncated notification harmless.
 */
async function handleGoNotification(rawBody: string): Promise<NotificationOutcome> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400, note: 'Unrecognised notification body.' };
  }

  // Before anything reads a payment id out of this body. No Go refund
  // notification format appears in any documentation we hold and Go refunds
  // are not supported here, so a refund-shaped body is refused rather than
  // read as the payment notification it is not.
  if (mentionsGoRefund(parsed)) {
    console.warn('[dlocal_go] refused a refund-shaped notification: Go refunds are unsupported');
    return { ok: false, status: 400, note: 'dLocal Go refund notifications are not supported.' };
  }

  const body = goNotificationSchema.safeParse(parsed);
  if (!body.success) {
    return { ok: false, status: 400, note: 'Unrecognised notification body.' };
  }

  return reconcileGoPayment(body.data.payment_id, 'notification');
}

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

/** Which path asked for a Go payment to be re-read. */
export type GoReconcileSource = 'notification' | 'reconcile';

/**
 * Read a Go payment from the provider and record what it says.
 *
 * The one entry point for "a Go payment may have changed": the notification
 * handler calls it with an id it was given, and an operator calls it through
 * `npm run task:reconcile-go-payment` with an id read out of the Go dashboard.
 * Both are the same operation, because in both cases the *provider's* answer is
 * the evidence and the caller's id is only a pointer.
 *
 * Matching is by provider payment id first, then by the merchant `order_id` the
 * provider echoes back. The second half is what resolves a creation whose
 * response we lost: our row has no provider payment id to match on, and
 * `order_id` is the key we chose before the POST went out. It is read from the
 * authenticated API response, never from the notification body.
 */
export async function reconcileGoPayment(
  providerPaymentId: string,
  source: GoReconcileSource,
): Promise<NotificationOutcome> {
  if (!dlocalGoConfig().configured) {
    return { ok: false, status: 503, note: 'dLocal Go is not configured on this server.' };
  }

  let payment;
  try {
    payment = await getGoPayment(providerPaymentId);
  } catch (error) {
    if (error instanceof DlocalGoApiError && error.isNotFound) {
      // Correctly signed, but names a payment the provider has never heard of.
      // 404 so a retry loop stops; nothing here changes any order.
      return { ok: false, status: 404, note: 'No such payment at the provider.' };
    }
    if (error instanceof DlocalGoApiError || error instanceof DlocalGoTransportError) {
      // We could not ask. 503 keeps the provider's retries coming, which is
      // exactly what we want: the next one may find the API healthy.
      console.warn(`[dlocal_go] could not read payment: ${error.message}`);
      return { ok: false, status: 503, note: 'Could not reach dLocal Go to confirm the payment.' };
    }
    if (error instanceof DlocalGoRequestError) {
      return { ok: false, status: 400, note: 'Invalid provider payment id.' };
    }
    throw error;
  }

  const provider = normaliseGoPayment(payment);

  const row = await queryMaybe<PaymentRow>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments
      WHERE provider = 'dlocal_go' AND (provider_payment_id = $1 OR provider_order_id = $2)
      ORDER BY (provider_payment_id = $1) DESC LIMIT 1`,
    [provider.providerPaymentId, provider.merchantOrderId ?? ''],
  );

  if (!row) {
    return { ok: false, status: 404, note: 'No matching payment.' };
  }

  const order = await orderForPayment(row.order_id);

  const recorded = await recordGoPayment(
    row,
    order,
    payment,
    source === 'notification' ? PAYMENT_EVENT.NOTIFICATION : PAYMENT_EVENT.POLLED,
    source === 'notification' ? provider.eventKey : `${provider.eventKey}:reconcile`,
  );

  return recordedOutcome(recorded, provider, order);
}

// ---------------------------------------------------------------------------
// Reading and refreshing
// ---------------------------------------------------------------------------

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
 * Ask dLocal what actually happened, and record the answer.
 *
 * This is what the return-from-redirect page calls. The browser arriving back
 * at our callback URL is not evidence of anything — the customer can type that
 * URL — so the page that greets them is backed by an outbound call we made.
 */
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
  /** False when dLocal could not be reached or is not configured. */
  answered: boolean;
  /** The best state known, provider-confirmed or last-recorded. Null: no payment. */
  payment: PaymentView | null;
}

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
  // Nothing to ask about: no provider id means the POST never landed.
  if (!row.provider_payment_id) return { answered: false, payment: toView(row, orderNumber) };
  // Settled states never change behind our back; spending a provider call on
  // one is pure latency for the customer staring at the page.
  if (!LIVE_STATES.includes(row.state)) return { answered: true, payment: toView(row, orderNumber) };

  const order = await orderForPayment(row.order_id);

  try {
    // Routed from the row, not from current configuration. A payment opened
    // through one provider is only ever read back from that provider: asking
    // the other one would at best 404 and at worst describe a different
    // payment that happens to share an id.
    const recorded = await refreshFromProvider(row, order);
    if (recorded === null) {
      // A provider string this code does not know. Never an answer, so the
      // expiry sweep leaves the order alone rather than inferring failure.
      console.warn(
        '[payments] provider response did not match the stored payment attempt; not refreshed',
      );
      return { answered: false, payment: toView(row, orderNumber) };
    }
    // A payload we refused to apply is not an answer either. Something is
    // wrong enough that an operator has to look, and releasing the stock
    // underneath them would be the worst available guess.
    return { answered: recorded.applied, payment: toView(recorded.row, orderNumber) };
  } catch (error) {
    if (
      error instanceof DlocalApiError ||
      error instanceof DlocalTransportError ||
      error instanceof DlocalNotConfiguredError ||
      error instanceof DlocalGoApiError ||
      error instanceof DlocalGoTransportError ||
      error instanceof DlocalGoNotConfiguredError ||
      error instanceof DlocalGoRequestError
    ) {
      return { answered: false, payment: toView(row, orderNumber) };
    }
    throw error;
  }
}

/**
 * Ask the row's own provider about it. Null when the provider is unsupported.
 *
 * The poll event ids keep each provider's own shape — status plus status code
 * for payins, status plus status detail for Go — so a poll that finds no change
 * is a duplicate event rather than a new row on every page refresh.
 */
async function refreshFromProvider(
  row: PaymentRow,
  order: OrderPaymentRow,
): Promise<RecordOutcome | null> {
  const providerPaymentId = row.provider_payment_id;
  if (providerPaymentId === null) return null;

  if (row.provider === 'dlocal_go') {
    const payment = await getGoPayment(providerPaymentId);
    return recordGoPayment(
      row,
      order,
      payment,
      PAYMENT_EVENT.POLLED,
      `${payment.id}:poll:${payment.status}:${payment.status_detail ?? '-'}`,
    );
  }

  if (row.provider === 'dlocal') {
    // The status endpoint is the authority for the current state. Read the
    // full payment as well so amount, currency, merchant order id and payment
    // identity are still checked before any state transition is applied.
    const [status, payment] = await Promise.all([
      getPaymentStatus(providerPaymentId),
      getPayment(providerPaymentId),
    ]);
    if (
      status.id !== providerPaymentId ||
      payment.id !== providerPaymentId ||
      status.id !== payment.id
    ) {
      return null;
    }

    const authoritativePayment: DlocalPayment = {
      ...payment,
      status: status.status,
      status_code: status.status_code ?? payment.status_code,
      status_detail: status.status_detail ?? payment.status_detail,
    };
    return recordProviderPayment(
      row,
      order,
      normaliseStandardPayment(authoritativePayment),
      PAYMENT_EVENT.POLLED,
      `${status.id}:poll:${status.status}:${status.status_code ?? '-'}`,
    );
  }

  return null;
}

/**
 * Where this payment's customer may be sent, or null.
 *
 * The stored `redirect_url` is validated on the way in; this is the second
 * check, at the moment of use, because a redirect is the one place where a
 * provider field becomes an instruction to the customer's browser. Belt and
 * braces on purpose — the braces being that nothing else in the application
 * ever builds a checkout URL.
 *
 * For dLocal Go the host must be the Go checkout domain. For payins it must not
 * be: a payins REDIRECT flow legitimately hands the customer to a wallet or
 * bank's own domain, so the only requirement there is HTTPS. Pinning a host
 * list on payins would break the methods it exists to support.
 */
export function paymentRedirectTarget(payment: PaymentView): string | null {
  const value = payment.redirectUrl;
  if (!value) return null;

  if (payment.provider === 'dlocal_go') {
    return isGoCheckoutUrl(value, dlocalGoConfig().checkoutHosts) ? value : null;
  }

  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/**
 * The state of an order's payment, confirmed with dLocal where possible.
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
 * Nothing here is expired without asking dLocal first when there is something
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
    ambiguous: boolean;
  }>(
    `SELECT o.id, o.order_number, p.provider_payment_id, COALESCE(p.ambiguous, false) AS ambiguous
       FROM orders o
       LEFT JOIN LATERAL (
         SELECT provider_payment_id, expires_at,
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
        -- is genuinely spoken for. Nothing writes expires_at yet - no dLocal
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
        // procedure is in docs/DLOCAL-GO.md: find the payment by its order_id
        // in the provider dashboard and run the reconcile task, or cancel the
        // order in admin if the provider has no payment for it.
        console.warn(
          `[expiry] order ${candidate.order_number} has a payment creation of unknown outcome; left for reconciliation`,
        );
        result.skipped += 1;
        continue;
      }

      if (candidate.provider_payment_id) {
        // Ask before assuming. A notification that never arrived is the one
        // failure this sweep would otherwise convert into a cancelled order the
        // customer has already paid for.
        const refreshed = await refreshPayment(candidate.order_number);
        if (refreshed.payment && paymentMoneyArrived(refreshed.payment.state)) {
          result.rescued += 1;
          continue;
        }
        if (!refreshed.answered) {
          // dLocal did not answer, so this sweep has no opinion about this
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
