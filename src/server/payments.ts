/**
 * Payment orchestration: the bridge between the dLocal client and our tables.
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

import { appConfig, commerceConfig, dlocalConfig, isTest } from '@/lib/config';
import { isPgError, PG_ERROR, query, queryMaybe, queryOne, withTransaction, type Tx } from '@/lib/db';
import { koboFromDb, providerAmountToKobo } from '@/lib/money';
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
  dlocalAvailable,
} from './dlocal/client';
import {
  classifyDlocalStatus,
  createPayment,
  findPaymentByOrderId,
  getPayment,
  parseNotification,
  type DlocalPayer,
  type DlocalPayment,
} from './dlocal/payments';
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
  state: PaymentState;
  amountKobo: number;
  currency: string;
  providerPaymentId: string | null;
  providerOrderId: string;
  /** Where to send the customer. Null until the provider has answered. */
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
  /** dLocal answered, and said no. */
  | 'PROVIDER_ERROR'
  /** dLocal did not answer. The attempt is recoverable; do not re-send. */
  | 'PROVIDER_UNREACHABLE';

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
  id, order_id, attempt, provider_payment_id, provider_order_id,
  payment_method_id, payment_method_flow, amount_kobo, currency, state,
  provider_status, provider_status_code, provider_status_detail,
  redirect_url, bank_transfer, expires_at, environment, created_at, updated_at
`;

interface PaymentRow {
  id: string;
  order_id: string;
  attempt: number;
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
 * dLocal's notification body is the payment object — there is no event id in
 * it, so there is nothing naturally unique to dedupe on. The payment id alone
 * would be wrong: PENDING and then PAID for one payment are two events, and
 * deduping on `id` would drop the one that matters.
 *
 * Status plus status code makes the key change exactly when the meaning
 * changes, so a redelivery of the same news is a duplicate and a genuine
 * transition is not. dLocal retries up to 12 times over 4 days; this is what
 * makes those retries free.
 */
export function notificationEventId(payment: DlocalPayment): string {
  return `${payment.id}:${payment.status}:${payment.status_code ?? '-'}`;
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
  if (!dlocalAvailable()) {
    return {
      ok: false,
      reason: 'NOT_CONFIGURED',
      message: 'Online payment is not configured on this server yet.',
    };
  }

  const reserved = await reserveAttempt(input);
  if (!reserved.ok) return reserved;
  if (reserved.resume) {
    return { ok: true, payment: toView(reserved.payment, reserved.order.order_number), reused: true };
  }

  return completeAttempt(reserved.order, reserved.payment, input, {
    lookupFirst: reserved.lookupFirst,
    mayCreate: reserved.mayCreate,
  });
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
async function reserveAttempt(input: StartPaymentInput): Promise<ReserveResult> {
  const config = dlocalConfig();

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
         ) VALUES ($1, $2, 'dlocal', $3, $4, $5, $6, 'PENDING', $7)
         RETURNING ${PAYMENT_COLUMNS}`,
        [
          order.id,
          next.attempt,
          providerOrderId,
          input.paymentMethodId ?? null,
          koboFromDb(order.total_kobo),
          order.currency,
          config.environment,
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
 * Step two: talk to dLocal, then step three: record what it said.
 *
 * The lookup-before-create branch is the whole reason the reservation row is
 * written first. A payment whose POST timed out may well exist at dLocal; we
 * find out by asking for the key, not by sending it again.
 */
async function completeAttempt(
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
          callbackUrl: `${base}/orders/${encodeURIComponent(order.order_number)}/pay/return`,
          description: `Unique Kitchen order ${order.order_number}`,
          ...(input.sandboxStatusCode ? { sandboxStatusCode: input.sandboxStatusCode } : {}),
        },
        { country: config.country, currency: config.currency, environment: config.environment },
      );
    }

    const stored = await recordProviderPayment(reservation, order, payment, PAYMENT_EVENT.CREATED);
    return { ok: true, payment: toView(stored, order.order_number), reused: false };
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
      await failReservation(reservation, error);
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

// ---------------------------------------------------------------------------
// Recording provider outcomes
// ---------------------------------------------------------------------------

/**
 * The single place a provider payload turns into our state.
 *
 * Both the create path and the notification path funnel through here, so the
 * amount check, the sanitising, and the state transition cannot be forgotten
 * on one path and remembered on the other.
 */
async function recordProviderPayment(
  reservation: PaymentRow,
  order: OrderPaymentRow,
  payment: DlocalPayment,
  eventType: string,
  eventId?: string,
): Promise<PaymentRow> {
  return withTransaction(async (tx) => {
    const row = await tx.queryOne<PaymentRow>(
      `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE id = $1 FOR UPDATE`,
      [reservation.id],
    );

    const flow = payment.payment_method_flow ?? null;
    const bankTransfer = payment.bank_transfer ?? null;
    const target = resolveState(payment.status, bankTransfer !== null);

    await recordPaymentEvent(tx, {
      paymentId: row.id,
      eventId: eventId ?? `${payment.id}:create:${randomUUID()}`,
      eventType,
      status: payment.status,
      statusCode: payment.status_code ?? null,
      payload: payment,
      signatureVerified: true,
    });

    // The amount dLocal is collecting must be the amount we asked for. A
    // provider payload is not user input, but it is still not our number, and
    // a mismatch here is the difference between a ₦168,000 order and a ₦1 one.
    const expected = koboFromDb(row.amount_kobo);
    const actual = providerAmountToKobo(payment.amount);
    if (actual !== expected) {
      await recordPaymentEvent(tx, {
        paymentId: row.id,
        eventId: `${payment.id}:mismatch:${actual}`,
        eventType: PAYMENT_EVENT.AMOUNT_MISMATCH,
        status: payment.status,
        statusCode: payment.status_code ?? null,
        payload: { expected_kobo: expected, provider_amount: payment.amount },
        signatureVerified: true,
      });
      await tx.query(
        `INSERT INTO audit_logs (action, entity_type, entity_id, metadata)
         VALUES ('payment.amount_mismatch', 'payment', $1, $2::jsonb)`,
        [row.id, JSON.stringify({ expected_kobo: expected, provider_amount_kobo: actual })],
      );
      // Record everything, change nothing. An operator decides.
      return row;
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
        payment.id,
        payment.payment_method_id ?? null,
        flow,
        canTransitionPayment(row.state, target) ? target : row.state,
        payment.status,
        payment.status_code ?? null,
        payment.status_detail ?? null,
        payment.redirect_url ?? null,
        bankTransfer ? JSON.stringify(bankTransfer) : null,
      ],
    );

    await applyToOrder(tx, order, updated, payment);
    return updated;
  });
}

/** dLocal's vocabulary → ours. `bank_transfer` present means the money has not moved yet. */
function resolveState(providerStatus: string, hasBankTransfer: boolean): PaymentState {
  switch (classifyDlocalStatus(providerStatus)) {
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
  provider: DlocalPayment,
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
        provider_payment_id: provider.id,
        payment_method_id: provider.payment_method_id ?? null,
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
        provider_payment_id: provider.id,
        status_detail: provider.status_detail ?? null,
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
        { provider_payment_id: provider.id },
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
        { provider_payment_id: provider.id },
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

/** dLocal refused to open the payment. Close the reservation so a retry can open a new one. */
async function failReservation(reservation: PaymentRow, error: DlocalApiError): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE payments
          SET state = 'FAILED',
              provider_status_detail = $2,
              provider_status_code = $3,
              updated_at = now()
        WHERE id = $1 AND state = 'PENDING'`,
      [reservation.id, error.message.slice(0, 500), error.code === null ? null : String(error.code)],
    );
    await recordPaymentEvent(tx, {
      paymentId: reservation.id,
      eventId: `${reservation.provider_order_id}:create_failed:${randomUUID()}`,
      eventType: PAYMENT_EVENT.FAILED_TO_CREATE,
      status: null,
      statusCode: error.code === null ? null : String(error.code),
      payload: { status: error.status, code: error.code, param: error.param },
      signatureVerified: true,
    });
  });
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

/**
 * Handle one dLocal notification.
 *
 * Order matters and is not negotiable: verify the signature over the raw bytes,
 * then parse, then record, then act. `payment_events` is written inside the same
 * transaction as the state change, so a 200 is only ever returned for work that
 * is durably committed — dLocal is entitled to retry anything else.
 */
export async function handleNotification(input: NotificationInput): Promise<NotificationOutcome> {
  const config = dlocalConfig();
  if (!config.configured || !config.xLogin || !config.secretKey) {
    return { ok: false, status: 503, note: 'dLocal is not configured on this server.' };
  }

  const verified = verifyNotificationSignature({
    authorization: input.authorization,
    date: input.date,
    rawBody: input.rawBody,
    xLogin: config.xLogin,
    secretKey: config.secretKey,
  });

  if (!verified) {
    // No detail in the response. An attacker probing the HMAC learns nothing
    // from us about why their forgery failed.
    return { ok: false, status: 401, note: 'Signature verification failed.' };
  }

  // One endpoint receives both payment and refund notifications, because
  // `notification_url` is per-request and we send the same URL for both. The
  // body is the only discriminator, so it is parsed once — to `unknown` — and
  // forked before either schema sees it.
  //
  // The fork must come *first*. A refund notification satisfies
  // `dlocalPaymentSchema` cleanly: it has an `id`, an `amount`, a `currency`
  // and a `status`. Parsing it as a payment would look up the payment whose id
  // is the *refund's* id, and a `SUCCESS` refund would be read as a paid
  // payment — committing stock for money that had just gone back out.
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.rawBody);
  } catch {
    return { ok: false, status: 400, note: 'Unrecognised notification body.' };
  }

  if (isRefundNotification(parsed)) {
    const outcome = await handleRefundNotification(parsed);
    return outcome.ok
      ? { ok: true, status: 200, note: outcome.note }
      : { ok: false, status: outcome.status === 400 ? 400 : 404, note: outcome.note };
  }

  let payment: DlocalPayment;
  try {
    payment = parseNotification(parsed);
  } catch {
    return { ok: false, status: 400, note: 'Unrecognised notification body.' };
  }

  const row = await queryMaybe<PaymentRow>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments
      WHERE provider_payment_id = $1 OR provider_order_id = $2
      ORDER BY (provider_payment_id = $1) DESC LIMIT 1`,
    [payment.id, payment.order_id ?? ''],
  );

  if (!row) {
    // A signed notification for a payment we have no record of. Genuinely
    // possible in sandbox after a database reset; 404 tells dLocal to stop
    // retrying something we can never reconcile.
    return { ok: false, status: 404, note: 'No matching payment.' };
  }

  const order = await queryOne<OrderPaymentRow>(
    `SELECT o.id, o.order_number, o.payment_state, o.total_kobo, o.currency,
            o.contact_name, o.contact_phone,
            COALESCE(o.guest_email, u.email) AS contact_email
       FROM orders o LEFT JOIN users u ON u.id = o.user_id
      WHERE o.id = $1`,
    [row.order_id],
  );

  await recordProviderPayment(
    row,
    order,
    payment,
    PAYMENT_EVENT.NOTIFICATION,
    notificationEventId(payment),
  );

  return { ok: true, status: 200, note: `Recorded ${payment.status} for ${order.order_number}.` };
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
interface RefreshOutcome {
  /** False when dLocal could not be reached or is not configured. */
  answered: boolean;
  /** The best state known, provider-confirmed or last-recorded. Null: no payment. */
  payment: PaymentView | null;
}

async function refreshPayment(orderNumber: string): Promise<RefreshOutcome> {
  const row = await queryMaybe<PaymentRow>(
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

  const order = await queryOne<OrderPaymentRow>(
    `SELECT o.id, o.order_number, o.payment_state, o.total_kobo, o.currency,
            o.contact_name, o.contact_phone,
            COALESCE(o.guest_email, u.email) AS contact_email
       FROM orders o LEFT JOIN users u ON u.id = o.user_id
      WHERE o.id = $1`,
    [row.order_id],
  );

  try {
    const payment = await getPayment(row.provider_payment_id);
    const updated = await recordProviderPayment(
      row,
      order,
      payment,
      PAYMENT_EVENT.POLLED,
      `${payment.id}:poll:${payment.status}:${payment.status_code ?? '-'}`,
    );
    return { answered: true, payment: toView(updated, orderNumber) };
  } catch (error) {
    if (
      error instanceof DlocalApiError ||
      error instanceof DlocalTransportError ||
      error instanceof DlocalNotConfiguredError
    ) {
      return { answered: false, payment: toView(row, orderNumber) };
    }
    throw error;
  }
}

/**
 * The state of an order's payment, confirmed with dLocal where possible.
 *
 * A provider that is down must not turn the customer's order page into an
 * error page, so a failed lookup falls back to the state we last recorded,
 * which is honest about what we know.
 */
export async function refreshPaymentFromProvider(orderNumber: string): Promise<PaymentView | null> {
  return (await refreshPayment(orderNumber)).payment;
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
  /** Candidates left alone because the provider could not be reached. */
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
  }>(
    `SELECT o.id, o.order_number, p.provider_payment_id
       FROM orders o
       LEFT JOIN LATERAL (
         SELECT provider_payment_id, expires_at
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
    [LIVE_STATES, cutoff, transferCutoff, now],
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
