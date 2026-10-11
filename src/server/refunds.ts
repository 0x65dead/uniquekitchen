/**
 * Refunds: money going back out.
 *
 * This module is the *money* writer for refunds, deliberately separate from
 * `admin-orders.ts` (the goods writer) because `handleNotification` has to call
 * into it without dragging the order desk along, and because every function
 * that can change `orders.refunded_kobo` should be readable on one screen.
 *
 * Four rules hold everything else together.
 *
 *  1. **The provider decides, never the request.** `startRefund` records an
 *     intention and calls dLocal. It does not move `orders.payment_state` by
 *     one step. Only `settleRefund` does that, and only from a server-to-server
 *     provider statement — a signed notification, a synchronous response body,
 *     or a read we initiated. dLocal's own documentation is explicit that a
 *     refund may return `PENDING` and settle days later after it has emailed
 *     the buyer for their bank details.
 *
 *  2. **`settleRefund` is the only writer of `orders.refunded_kobo`,
 *     `orders.refunded_at` and the refunded payment states.** It is called from
 *     exactly three places — the synchronous response, the webhook, and the
 *     reconciler — so there is one piece of arithmetic to get right rather than
 *     three that can disagree. It takes the `refunds` row `FOR UPDATE` and
 *     returns early unless it is still `PENDING`, which is what makes a
 *     redelivered notification free.
 *
 *  3. **Our key is written before the call.** `POST /refunds` is not retryable,
 *     so a lost response is ambiguous: re-sending could pay the customer twice.
 *     `order_refund_id` is committed first, which turns the ambiguity into a
 *     question — `GET /orders/refunds/{order_refund_id}` — instead of a
 *     gamble. This is the refund analogue of `providerOrderIdFor`.
 *
 *  4. **The ceiling is money actually received, not the order total.** An order
 *     with two `PAID` attempts really has been paid twice, and capping refunds
 *     at `total_kobo` would strand the excess. `refundableKobo` sums the paid
 *     payments, and the comparison is written out explicitly because
 *     `subtractKobo` clamps at zero and would turn an over-refund into a
 *     silent `0`.
 *
 * What this module does *not* do: restock. A refund is a money event. Goods
 * come back through the fulfilment path (`RETURNED` → `return_stock`), which
 * may happen before a refund, after one, or not at all.
 *
 * And what it does not do *yet*: refund a dLocal **Go** payment. Everything
 * here is written against the payins refund API — `POST /refunds`,
 * `GET /refunds/{id}`, `GET /orders/refunds/{our key}` — and no Go refund
 * endpoint appears in any documentation this repository holds. Rather than
 * guess at one, `reserveRefund` refuses a Go payment outright with a message
 * the order desk can act on, and the reconciler below only ever polls payins
 * refunds. `docs/DLOCAL-GO.md` records the limitation and the manual procedure.
 */

import { randomUUID } from 'node:crypto';

import { appConfig, dlocalConfig, paymentProviderLabel } from '@/lib/config';
import { isPgError, PG_ERROR, query, queryMaybe, withTransaction, type Tx } from '@/lib/db';
import { EMAIL_TEMPLATE } from '@/lib/email';
import { koboFromDb, providerAmountToKobo } from '@/lib/money';
import { canTransitionPayment, type PaymentState } from '@/lib/order-state';

import {
  DlocalApiError,
  DlocalNotConfiguredError,
  DlocalTransportError,
} from './dlocal/client';
import {
  classifyRefundStatus,
  createRefund,
  getOrderRefund,
  getRefund,
  parseRefundNotification,
  REFUND_STATUS,
  snapshotFromOrderRefund,
  snapshotFromRefund,
  type RefundSnapshot,
  type RefundStatus,
  type RefundStatusClass,
} from './dlocal/refunds';
import { queueOrderEmail } from './notifications';
import { recordOrderEvent, type EventActor } from './order-events';
import { findOrder } from './order-view';
import { recordPaymentEvent } from './payment-events';

/* ---------------------------------------------------------------- events -- */

/** Event types this module writes to `payment_events` and `order_events`. */
export const REFUND_EVENT = {
  REQUESTED: 'refund.requested',
  SETTLED: 'refund.settled',
  REJECTED: 'refund.rejected',
  /** A signed refund notification for a refund we have no record of. */
  UNMATCHED: 'refund.unmatched',
  /** The provider echoed an amount that is not the one we asked for. */
  AMOUNT_MISMATCH: 'refund.amount_mismatch',
  /** dLocal refused the request outright. */
  FAILED_TO_CREATE: 'refund.create_failed',
} as const;

/* ----------------------------------------------------------------- types -- */

export interface RefundView {
  id: string;
  orderId: string;
  paymentId: string;
  orderRefundId: string;
  providerRefundId: string | null;
  amountKobo: number;
  currency: string;
  status: RefundStatus;
  reason: string | null;
  providerStatus: string | null;
  providerStatusDetail: string | null;
  settledAt: Date | null;
  createdAt: Date;
}

/**
 * Why a refund could not be started.
 *
 * A closed set of reasons rather than thrown errors, mirroring
 * `FulfilmentResult`: every one of these is an ordinary answer the order desk
 * needs to read, not an exception. The UI maps each to a sentence.
 */
export type RefundFailureReason =
  | 'NOT_CONFIGURED'
  | 'NOT_FOUND'
  | 'NOT_REFUNDABLE'
  | 'AMOUNT_TOO_LARGE'
  | 'REFUND_IN_FLIGHT'
  | 'METHOD_UNSUPPORTED'
  /**
   * The payment was taken through a provider whose refund API this integration
   * does not implement — dLocal Go. Deliberately distinct from
   * `METHOD_UNSUPPORTED`: that is about a payment method within payins, this is
   * about the provider itself, and the order desk's next step differs.
   */
  | 'PROVIDER_UNSUPPORTED'
  | 'PROVIDER_ERROR'
  | 'FORBIDDEN';

export type RefundResult =
  | { ok: true; refund: RefundView; settled: boolean }
  | { ok: false; reason: RefundFailureReason; message: string };

export interface StartRefundInput {
  orderNumber: string;
  amountKobo: number;
  reason: string;
  /** The staff member requesting it. Recorded for attribution. */
  actor: EventActor;
}

/* ----------------------------------------------------------------- rows --- */

const REFUND_COLUMNS = `
  id, order_id, payment_id, order_refund_id, provider_refund_id,
  amount_kobo::text AS amount_kobo, currency, status, reason,
  provider_status, provider_status_code, provider_status_detail,
  settled_at, created_at
`;

interface RefundRow {
  id: string;
  order_id: string;
  payment_id: string;
  order_refund_id: string;
  provider_refund_id: string | null;
  amount_kobo: string;
  currency: string;
  status: RefundStatus;
  reason: string | null;
  provider_status: string | null;
  provider_status_code: string | null;
  provider_status_detail: string | null;
  settled_at: Date | null;
  created_at: Date;
}

function toView(row: RefundRow): RefundView {
  return {
    id: row.id,
    orderId: row.order_id,
    paymentId: row.payment_id,
    orderRefundId: row.order_refund_id,
    providerRefundId: row.provider_refund_id,
    amountKobo: koboFromDb(row.amount_kobo),
    currency: row.currency,
    status: row.status,
    reason: row.reason,
    providerStatus: row.provider_status,
    providerStatusDetail: row.provider_status_detail,
    settledAt: row.settled_at,
    createdAt: row.created_at,
  };
}

/* ------------------------------------------------------------- our keys --- */

/**
 * The key we send as `order_refund_id`, and the only handle we have on a refund
 * whose creation response was lost.
 *
 * Shaped like `providerOrderIdFor` so a dLocal dashboard reads the same way for
 * both: `UK-23092026-4-RF1`. The counter is the number of refunds already
 * recorded against the order, so it is unique per order without a round trip,
 * and the database's UNIQUE constraint on `order_refund_id` is what makes that
 * true under concurrency rather than merely likely. dLocal's documented limit
 * is 125 characters; an order number is 14 and the suffix is single digits.
 */
export function refundOrderIdFor(orderNumber: string, sequence: number): string {
  return `${orderNumber}-RF${sequence}`;
}

/**
 * The dedupe key for a refund event.
 *
 * Status is part of it for the same reason it is part of `notificationEventId`:
 * `PENDING` then `SUCCESS` for one refund are two events, and deduping on the
 * id alone would drop the one that moves the money.
 */
function refundEventId(providerRefundId: string, status: string, statusCode: string | null): string {
  return `refund:${providerRefundId}:${status}:${statusCode ?? '-'}`;
}

/* ------------------------------------------------------------- ceilings --- */

/**
 * The most that may ever be refunded against an order: money actually received.
 *
 * Not `orders.total_kobo`. In the normal case the two are equal, but an order
 * that was paid twice — a duplicate the expiry sweep did not catch, a customer
 * who paid after a failed attempt settled late — has genuinely received more
 * than its total, and the excess is refundable. Reading the payments is correct
 * in both cases; reading the total is correct in only one.
 *
 * `PARTIALLY_REFUNDED` and `REFUNDED` payments stay in the sum on purpose: the
 * money arrived, and what has since gone back out is tracked separately in
 * `orders.refunded_kobo`. Dropping them here would shrink the ceiling as
 * refunds succeed and reject the last legitimate one.
 */
export async function refundableKobo(exec: Pick<Tx, 'query'>, orderId: string): Promise<number> {
  const rows = await exec.query<{ total: string }>(
    `SELECT COALESCE(SUM(amount_kobo), 0)::text AS total
       FROM payments
      WHERE order_id = $1
        AND state IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')`,
    [orderId],
  );
  return koboFromDb(rows[0]?.total ?? '0');
}

/**
 * Methods whose refund support dLocal's Nigeria capability table states
 * explicitly as "Refunds: Yes".
 *
 * `NG` — Bank Transfer (Direct Debit) — is absent, and that absence is the
 * point: its capability table has an "Enrollment Cancellation" row where every
 * other method has a "Refunds" row. Nothing in any document we hold says
 * whether a Direct Debit mandate payment can be refunded through the refunds
 * API. So the order desk is told that plainly instead of being given a button
 * that might fail after the customer has been promised their money.
 *
 * A null or unrecognised method is allowed through: the vast majority of
 * payments are cards, where refunds are documented, and refusing on an
 * unfamiliar code would block a legitimate refund on a method dLocal added
 * after this was written. A provider refusal is handled as `REJECTED`.
 */
const REFUND_UNSUPPORTED_METHODS: readonly string[] = ['NG'];

/* --------------------------------------------------------- starting one --- */

interface OrderRefundRow {
  id: string;
  order_number: string;
  payment_state: PaymentState;
  refunded_kobo: string;
  currency: string;
}

interface PaidPaymentRow {
  id: string;
  provider: string;
  provider_payment_id: string;
  payment_method_id: string | null;
  currency: string;
}

type Reservation =
  | { ok: true; refund: RefundRow; providerPaymentId: string; orderNumber: string }
  | { ok: false; reason: RefundFailureReason; message: string };

/**
 * Request a refund.
 *
 * Reserve → call → record, the same three-step shape `startPayment` uses and
 * for the same reason: the provider call must not hold a transaction open, and
 * the evidence that we asked must exist before we can lose the answer.
 */
export async function startRefund(input: StartRefundInput): Promise<RefundResult> {
  // Note what is *not* checked here: whether payins is configured. That check
  // belongs after the payment row has been read, inside `reserveRefund`, so
  // that a dLocal Go payment is refused for being a Go payment rather than for
  // a missing payins credential it would never have used.
  const reserved = await reserveRefund(input);
  if (!reserved.ok) return reserved;

  const { refund, providerPaymentId } = reserved;

  let snapshot: RefundSnapshot;
  try {
    snapshot = snapshotFromRefund(
      await createRefund({
        paymentId: providerPaymentId,
        orderRefundId: refund.order_refund_id,
        amountKobo: koboFromDb(refund.amount_kobo),
        currency: refund.currency,
        notificationUrl: notificationUrl(),
      }),
    );
  } catch (error) {
    return await handleCreateFailure(refund, error);
  }

  const applied = await withTransaction((tx) => applySnapshot(tx, refund.id, snapshot, true));
  if (!applied.ok) return applied;

  const view = applied.refund;

  // dLocal answered, and the answer was no. That is a failure of *this*
  // refund even though the HTTP call succeeded, and it has to be reported as
  // one: `ok: true` here would reach the order desk as "Refund sent. The
  // customer has been emailed." for money that never moved. The row stays in
  // the history, carrying dLocal's own words about why.
  if (view.status === REFUND_STATUS.REJECTED || view.status === REFUND_STATUS.CANCELLED) {
    return {
      ok: false,
      reason: 'PROVIDER_ERROR',
      message: view.providerStatusDetail
        ? `dLocal refused this refund: ${view.providerStatusDetail}`
        : 'dLocal refused this refund. Check the refund history for what it said.',
    };
  }

  // `settled` means the money went back, which is only true of SUCCESS. A
  // PENDING refund is a real refund on its way, and the reconciler owns it
  // from here.
  return { ok: true, refund: view, settled: view.status === REFUND_STATUS.SUCCESS };
}

/**
 * The URL dLocal notifies about this refund.
 *
 * The same endpoint payments use. One route, two body shapes, told apart by
 * `isRefundNotification` — which is why there is no second webhook route and no
 * second environment variable to configure and get wrong.
 */
function notificationUrl(): string {
  return `${appConfig().url}/api/webhooks/dlocal`;
}

/**
 * Take the locks, check every precondition, write the intention.
 *
 * All of this is one transaction that commits *before* the provider call, so a
 * refund that dLocal accepts and never tells us about is still visible to the
 * reconciler. The alternative — holding the transaction across the HTTP call —
 * would keep a row lock open for the duration of a third party's latency.
 */
async function reserveRefund(input: StartRefundInput): Promise<Reservation> {
  return withTransaction(async (tx) => {
    const order = await tx.queryMaybe<OrderRefundRow>(
      `SELECT id, order_number, payment_state, refunded_kobo::text AS refunded_kobo, currency
         FROM orders WHERE order_number = $1 FOR UPDATE`,
      [input.orderNumber],
    );

    if (!order) {
      return { ok: false as const, reason: 'NOT_FOUND' as const, message: 'No such order.' };
    }

    if (order.payment_state !== 'PAID' && order.payment_state !== 'PARTIALLY_REFUNDED') {
      return {
        ok: false as const,
        reason: 'NOT_REFUNDABLE' as const,
        message: `An order in ${order.payment_state} has no money to refund.`,
      };
    }

    if (input.amountKobo <= 0) {
      return {
        ok: false as const,
        reason: 'NOT_REFUNDABLE' as const,
        message: 'A refund must be for more than zero.',
      };
    }

    // The payment the money came in on. `provider_payment_id` must be present:
    // it is what dLocal's refund endpoint keys on, and a paid payment without
    // one cannot be refunded through the API at all.
    //
    // `PARTIALLY_REFUNDED` is in the state list for the same reason those
    // states stay in `refundableKobo`'s sum: `settleRefund` mirrors the new
    // state onto the payment row, so a payment that has already given some
    // money back is no longer `PAID` — and matching on `PAID` alone would make
    // the *first* partial refund the last one this order could ever have.
    // `REFUNDED` is excluded because there is nothing left on it.
    //
    // The ordering prefers an untouched payment over a partially refunded one,
    // which only matters for an order paid more than once: refunding against
    // the attempt that still holds its full amount is the one dLocal is most
    // likely to accept.
    const payment = await tx.queryMaybe<PaidPaymentRow>(
      `SELECT id, provider, provider_payment_id, payment_method_id, currency
         FROM payments
        WHERE order_id = $1
          AND state IN ('PAID', 'PARTIALLY_REFUNDED')
          AND provider_payment_id IS NOT NULL
        ORDER BY CASE state WHEN 'PAID' THEN 0 ELSE 1 END, created_at DESC
        LIMIT 1`,
      [order.id],
    );

    if (!payment) {
      return {
        ok: false as const,
        reason: 'NOT_REFUNDABLE' as const,
        message: 'No settled dLocal payment is recorded against this order.',
      };
    }

    // The provider gate, before every other refund check and before any row is
    // written. Everything below is written against the payins refund API,
    // whose `POST /refunds` keys on a payins payment id; handing it a `DP-…`
    // id from dLocal Go would at best 404 and at worst, if the id spaces ever
    // overlapped, refund somebody else's payment. No Go refund endpoint exists
    // in any documentation this repository holds, so nothing is guessed — the
    // order desk is told, and `docs/DLOCAL-GO.md` has the manual procedure.
    if (payment.provider !== 'dlocal') {
      return {
        ok: false as const,
        reason: 'PROVIDER_UNSUPPORTED' as const,
        message:
          `This payment was taken through ${paymentProviderLabel(
            payment.provider === 'dlocal_go' ? 'dlocal_go' : null,
          )}, so it cannot be refunded from here. Refund it in the provider's own dashboard, ` +
          'then record the refund against this order manually.',
      };
    }

    // payins credentials are what actually send a refund. Checked here, after
    // the provider gate, so the reasons are reported in the order they matter.
    if (!dlocalConfig().configured) {
      return {
        ok: false as const,
        reason: 'NOT_CONFIGURED' as const,
        message: 'dLocal is not configured on this server, so no refund can be sent.',
      };
    }

    if (payment.payment_method_id && REFUND_UNSUPPORTED_METHODS.includes(payment.payment_method_id)) {
      return {
        ok: false as const,
        reason: 'METHOD_UNSUPPORTED' as const,
        message:
          'Refunds are not confirmed as supported for this payment method. Arrange the refund with dLocal directly and record it here afterwards.',
      };
    }

    const ceiling = await refundableKobo(tx, order.id);
    const alreadyRefunded = koboFromDb(order.refunded_kobo);

    // Written out rather than using `subtractKobo`, which clamps at zero and
    // would report a ₦1,000 over-refund as exactly affordable.
    if (alreadyRefunded + input.amountKobo > ceiling) {
      return {
        ok: false as const,
        reason: 'AMOUNT_TOO_LARGE' as const,
        message: 'That is more than the amount still refundable on this order.',
      };
    }

    const open = await tx.queryMaybe<{ id: string }>(
      `SELECT id FROM refunds WHERE payment_id = $1 AND status = 'PENDING' LIMIT 1`,
      [payment.id],
    );

    if (open) {
      return {
        ok: false as const,
        reason: 'REFUND_IN_FLIGHT' as const,
        message: 'A refund on this payment is already in progress. Wait for it to settle.',
      };
    }

    // The suffix counts refunds already recorded against the order, including
    // rejected ones: a key is burned once used, exactly as a payment attempt
    // number is, so a retry after a refusal gets a fresh one.
    const counted = await tx.queryOne<{ count: string }>(
      `SELECT count(*)::text AS count FROM refunds WHERE order_id = $1`,
      [order.id],
    );
    const orderRefundId = refundOrderIdFor(order.order_number, Number(counted.count) + 1);

    let refund: RefundRow;
    try {
      refund = await tx.queryOne<RefundRow>(
        `INSERT INTO refunds (
           order_id, payment_id, order_refund_id, amount_kobo, currency,
           status, reason, requested_by
         ) VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7)
         RETURNING ${REFUND_COLUMNS}`,
        [
          order.id,
          payment.id,
          orderRefundId,
          input.amountKobo,
          payment.currency,
          input.reason,
          input.actor.id,
        ],
      );
    } catch (error) {
      // `refunds_one_open_per_payment_idx` fired: two admins, or one admin
      // twice. The read above missed it because the other transaction had not
      // committed yet, which is exactly the race the index exists to lose.
      if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION)) {
        return {
          ok: false as const,
          reason: 'REFUND_IN_FLIGHT' as const,
          message: 'A refund on this payment is already in progress. Wait for it to settle.',
        };
      }
      throw error;
    }

    await recordOrderEvent(
      tx,
      order.id,
      REFUND_EVENT.REQUESTED,
      order.payment_state,
      order.payment_state,
      {
        refund_id: refund.id,
        order_refund_id: orderRefundId,
        amount_kobo: input.amountKobo,
      },
      { id: input.actor.id, message: input.reason },
    );

    return {
      ok: true as const,
      refund,
      providerPaymentId: payment.provider_payment_id,
      orderNumber: order.order_number,
    };
  });
}

/**
 * dLocal refused, or we never heard back.
 *
 * The distinction matters and is the only place in this module where it does.
 * An API *refusal* is an answer: no refund exists, and the row can be closed so
 * the order desk can try again. A *transport* failure is not an answer: the
 * refund may well have been created, so the row stays `PENDING` and the
 * reconciler asks `GET /orders/refunds/{order_refund_id}`. Closing it here
 * would hide a refund that is on its way to the customer.
 */
async function handleCreateFailure(refund: RefundRow, error: unknown): Promise<RefundResult> {
  if (error instanceof DlocalTransportError) {
    await withTransaction(async (tx) => {
      await recordPaymentEvent(tx, {
        paymentId: refund.payment_id,
        eventId: `refund:${refund.order_refund_id}:transport:${randomUUID()}`,
        eventType: REFUND_EVENT.FAILED_TO_CREATE,
        status: null,
        statusCode: null,
        payload: { order_refund_id: refund.order_refund_id, error: 'transport' },
        signatureVerified: true,
      });
    });
    return {
      ok: false,
      reason: 'PROVIDER_ERROR',
      message:
        'The refund request did not get a reply. It may still have been accepted, so it is left open and will be checked automatically. Do not re-submit.',
    };
  }

  if (error instanceof DlocalNotConfiguredError) {
    await closeRefund(refund, REFUND_STATUS.REJECTED, null, 'dLocal is not configured.');
    return { ok: false, reason: 'NOT_CONFIGURED', message: 'dLocal is not configured on this server.' };
  }

  if (error instanceof DlocalApiError) {
    await closeRefund(
      refund,
      REFUND_STATUS.REJECTED,
      error.code === null ? null : String(error.code),
      error.message.slice(0, 500),
    );
    return {
      ok: false,
      reason: 'PROVIDER_ERROR',
      message: `dLocal refused the refund: ${error.message}`,
    };
  }

  throw error;
}

/** Closes a refund that never reached the provider. Touches no order money. */
async function closeRefund(
  refund: RefundRow,
  status: RefundStatus,
  statusCode: string | null,
  detail: string,
): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE refunds
          SET status = $2, provider_status_code = $3, provider_status_detail = $4,
              settled_at = now(), updated_at = now()
        WHERE id = $1 AND status = 'PENDING'`,
      [refund.id, status, statusCode, detail],
    );
    await recordPaymentEvent(tx, {
      paymentId: refund.payment_id,
      eventId: `refund:${refund.order_refund_id}:create_failed:${randomUUID()}`,
      eventType: REFUND_EVENT.FAILED_TO_CREATE,
      status,
      statusCode,
      payload: { order_refund_id: refund.order_refund_id, detail },
      signatureVerified: true,
    });
    await recordOrderEvent(tx, refund.order_id, REFUND_EVENT.REJECTED, null, null, {
      refund_id: refund.id,
      detail,
    });
  });
}

/* --------------------------------------------------------- settling one --- */

type ApplyResult =
  | {
      ok: true;
      refund: RefundView;
      /**
       * The provider has given a final answer — which is not the same as the
       * money having gone back. A REJECTED refund is settled and returned
       * nothing. Callers that care about the money read `refund.status`.
       */
      settled: boolean;
    }
  | { ok: false; reason: RefundFailureReason; message: string };

/**
 * Record a provider statement about one refund and settle it if it is terminal.
 *
 * Called from the synchronous response, the webhook and the reconciler. The
 * `FOR UPDATE` plus the `status = 'PENDING'` guard is the settle-once latch:
 * whichever of the three arrives first does the work, and the others find the
 * row already terminal and return it unchanged. That is what stops a
 * redelivered notification from incrementing `refunded_kobo` twice.
 */
async function applySnapshot(
  tx: Tx,
  refundId: string,
  snapshot: RefundSnapshot,
  signatureVerified: boolean,
): Promise<ApplyResult> {
  const row = await tx.queryMaybe<RefundRow>(
    `SELECT ${REFUND_COLUMNS} FROM refunds WHERE id = $1 FOR UPDATE`,
    [refundId],
  );

  if (!row) {
    return { ok: false, reason: 'NOT_FOUND', message: 'No such refund.' };
  }

  // Record the evidence whatever the status, and before the early return: a
  // statement about an already-settled refund is still worth keeping, and the
  // `ON CONFLICT DO NOTHING` on `provider_event_id` makes a redelivery a no-op
  // rather than a duplicate row.
  await recordPaymentEvent(tx, {
    paymentId: row.payment_id,
    eventId: refundEventId(
      snapshot.providerRefundId ?? row.order_refund_id,
      snapshot.status,
      snapshot.statusCode,
    ),
    eventType: REFUND_EVENT.SETTLED,
    status: snapshot.status,
    statusCode: snapshot.statusCode,
    // Raw, not pre-sanitised: `recordPaymentEvent` strips the payload on the
    // way into the column, and doing it twice here only suggests it doesn't.
    payload: snapshot.raw,
    signatureVerified,
  });

  // Learn dLocal's id the first time we see it — the reconciler prefers it over
  // our key, and a transport-failed create has none until now.
  if (snapshot.providerRefundId && row.provider_refund_id !== snapshot.providerRefundId) {
    await tx.query(`UPDATE refunds SET provider_refund_id = $2, updated_at = now() WHERE id = $1`, [
      row.id,
      snapshot.providerRefundId,
    ]);
    row.provider_refund_id = snapshot.providerRefundId;
  }

  await tx.query(
    `UPDATE refunds
        SET provider_status = $2, provider_status_code = $3,
            provider_status_detail = $4, updated_at = now()
      WHERE id = $1`,
    [row.id, snapshot.status, snapshot.statusCode, snapshot.statusDetail ?? null],
  );

  if (row.status !== REFUND_STATUS.PENDING) {
    // Already settled. Everything above is additive evidence; nothing below
    // may run a second time.
    const current = await tx.queryOne<RefundRow>(
      `SELECT ${REFUND_COLUMNS} FROM refunds WHERE id = $1`,
      [row.id],
    );
    return { ok: true, refund: toView(current), settled: true };
  }

  const classification = classifyRefundStatus(snapshot.status);
  await settleRefund(tx, row, classification, snapshot);

  const current = await tx.queryOne<RefundRow>(`SELECT ${REFUND_COLUMNS} FROM refunds WHERE id = $1`, [
    row.id,
  ]);
  return {
    ok: true,
    refund: toView(current),
    settled: current.status !== REFUND_STATUS.PENDING,
  };
}

/** Our lifecycle value for a provider status. */
function ourStatusFor(classification: RefundStatusClass, providerStatus: string): RefundStatus {
  switch (classification) {
    case 'succeeded':
      return REFUND_STATUS.SUCCESS;
    case 'failed':
      // `classifyRefundStatus` only answers 'failed' for these two, so this is
      // a narrowing rather than a guess — and it keeps the distinction the
      // order desk cares about: refused by the bank versus called off.
      return providerStatus === REFUND_STATUS.CANCELLED
        ? REFUND_STATUS.CANCELLED
        : REFUND_STATUS.REJECTED;
    case 'pending':
    case 'unknown':
      // An unrecognised status leaves the refund open. It must not become
      // SUCCESS (money we have not confirmed left) nor REJECTED (a refund the
      // customer may yet receive), and it must not throw — a throw inside the
      // webhook would make dLocal retry for four days over a string.
      return REFUND_STATUS.PENDING;
  }
}

/**
 * The single writer of `orders.refunded_kobo`, `orders.refunded_at` and the
 * refunded payment states.
 *
 * Callers must already hold the `refunds` row `FOR UPDATE` and have confirmed
 * it is `PENDING`.
 */
async function settleRefund(
  tx: Tx,
  refund: RefundRow,
  classification: RefundStatusClass,
  snapshot: RefundSnapshot,
): Promise<void> {
  const status = ourStatusFor(classification, snapshot.status);

  if (status === REFUND_STATUS.PENDING) {
    // Nothing terminal to record. The reconciler will ask again.
    return;
  }

  if (classification === 'failed') {
    await tx.query(
      `UPDATE refunds SET status = $2, settled_at = now(), updated_at = now() WHERE id = $1`,
      [refund.id, status],
    );
    await recordOrderEvent(tx, refund.order_id, REFUND_EVENT.REJECTED, null, null, {
      refund_id: refund.id,
      provider_status: snapshot.status,
      status_detail: snapshot.statusDetail ?? null,
    });
    // The order's money is untouched: nothing went back out.
    return;
  }

  const amountKobo = koboFromDb(refund.amount_kobo);

  // If dLocal echoed an amount, it must be the one we asked for. A mismatch is
  // recorded and the refund still settles for the amount *they* report, because
  // that is the money that actually moved — but it is flagged loudly, because
  // a provider refunding a different figure than requested is the kind of thing
  // that must never be discovered from a customer complaint.
  let ledgerKobo = amountKobo;
  const echoed = typeof snapshot.raw.amount === 'number' ? snapshot.raw.amount : null;
  if (echoed !== null) {
    const echoedKobo = providerAmountToKobo(echoed);
    if (echoedKobo !== amountKobo) {
      ledgerKobo = echoedKobo;
      await recordPaymentEvent(tx, {
        paymentId: refund.payment_id,
        eventId: `refund:${refund.order_refund_id}:mismatch:${echoedKobo}`,
        eventType: REFUND_EVENT.AMOUNT_MISMATCH,
        status: snapshot.status,
        statusCode: snapshot.statusCode,
        payload: { requested_kobo: amountKobo, provider_kobo: echoedKobo },
        signatureVerified: true,
      });
      await recordOrderEvent(tx, refund.order_id, REFUND_EVENT.AMOUNT_MISMATCH, null, null, {
        refund_id: refund.id,
        requested_kobo: amountKobo,
        provider_kobo: echoedKobo,
      });
    }
  }

  await tx.query(
    `UPDATE refunds
        SET status = 'SUCCESS', amount_kobo = $2, settled_at = now(), updated_at = now()
      WHERE id = $1`,
    [refund.id, ledgerKobo],
  );

  const order = await tx.queryOne<{
    id: string;
    order_number: string;
    payment_state: PaymentState;
    refunded_kobo: string;
  }>(
    `SELECT id, order_number, payment_state, refunded_kobo::text AS refunded_kobo
       FROM orders WHERE id = $1 FOR UPDATE`,
    [refund.order_id],
  );

  const ceiling = await refundableKobo(tx, order.id);
  const refundedTotal = koboFromDb(order.refunded_kobo) + ledgerKobo;
  const fullyRefunded = refundedTotal >= ceiling;
  const next: PaymentState = fullyRefunded ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

  // The ledger moves whether or not the state does — a second partial refund is
  // a PARTIALLY_REFUNDED → PARTIALLY_REFUNDED no-op as far as the enum is
  // concerned, and the running total is the only thing that records it.
  await tx.query(
    `UPDATE orders
        SET refunded_kobo = $2,
            refunded_at = CASE WHEN $3 THEN COALESCE(refunded_at, now()) ELSE refunded_at END,
            payment_state = CASE WHEN $4 THEN $5::payment_state ELSE payment_state END,
            updated_at = now()
      WHERE id = $1`,
    [
      order.id,
      refundedTotal,
      fullyRefunded,
      canTransitionPayment(order.payment_state, next),
      next,
    ],
  );

  // The payment row mirrors the order so the two never disagree about whether
  // this money came back, which is what keeps `refundableKobo` stable.
  await tx.query(
    `UPDATE payments SET state = $2::payment_state, updated_at = now()
      WHERE id = $1 AND state IN ('PAID', 'PARTIALLY_REFUNDED')`,
    [refund.payment_id, next],
  );

  await recordOrderEvent(
    tx,
    order.id,
    REFUND_EVENT.SETTLED,
    order.payment_state,
    next,
    {
      refund_id: refund.id,
      amount_kobo: ledgerKobo,
      refunded_total_kobo: refundedTotal,
      provider_refund_id: refund.provider_refund_id,
    },
  );

  // Read back through the transaction: the UPDATEs above are not visible
  // outside it yet, and an email built from the pre-settlement row would show
  // the order as merely PAID.
  const view = await findOrder(order.order_number, tx);
  if (view === null) return;

  await queueOrderEmail(EMAIL_TEMPLATE.ORDER_REFUNDED, view, {
    exec: tx,
    // `refundKobo` is *this* refund, not the cumulative: it is the figure the
    // customer will see on their statement and the one they need to recognise.
    extras: { refundKobo: ledgerKobo, reason: refund.reason },
  });
}

/* --------------------------------------------------------- notifications -- */

/**
 * Handle a refund notification whose signature has already been verified by
 * `handleNotification`.
 *
 * Correlation is `order_refund_id` first — our own key, which we chose and
 * which cannot be anything else — then dLocal's `id`. The notification's
 * `order_id` is deliberately never matched on: dLocal's own example gives it a
 * value byte-identical to `transaction_id` while the Refund Object documents it
 * as the merchant's payment id, and a field whose meaning is contradicted by
 * its own example is not something to route money on.
 */
export async function handleRefundNotification(
  body: unknown,
): Promise<{ ok: boolean; status: 200 | 400 | 404; note: string }> {
  let refund;
  try {
    refund = parseRefundNotification(body);
  } catch {
    return { ok: false, status: 400, note: 'Unrecognised refund notification body.' };
  }

  const snapshot = snapshotFromRefund(refund);

  const row = await queryMaybe<{ id: string }>(
    `SELECT id FROM refunds
      WHERE order_refund_id = $1 OR provider_refund_id = $2
      ORDER BY (order_refund_id = $1) DESC LIMIT 1`,
    [refund.order_refund_id ?? '', refund.id],
  );

  if (!row) {
    // A signed notification for a refund we have no record of. Possible in
    // sandbox after a database reset, or if a refund was raised in dLocal's
    // dashboard rather than here. 404 tells dLocal to stop retrying something
    // we can never reconcile; the event is still worth recording, but there is
    // no payment row to hang it on, so the note is the record.
    return { ok: false, status: 404, note: 'No matching refund.' };
  }

  const result = await withTransaction((tx) => applySnapshot(tx, row.id, snapshot, true));

  return result.ok
    ? { ok: true, status: 200, note: `Recorded refund ${snapshot.status}.` }
    : { ok: false, status: 404, note: result.message };
}

/* ------------------------------------------------------------ reconciler -- */

export interface RefundSweepResult {
  checked: number;
  settled: number;
  stillPending: number;
  unresolved: number;
}

/**
 * Ask dLocal about every refund we still think is open.
 *
 * This is what makes the webhook non-load-bearing for correctness. A dropped
 * notification, a deploy during a redelivery window, a `POST /refunds` whose
 * response was lost — all of them end here, and all of them are answered by a
 * read we initiate rather than by waiting.
 *
 * `provider_refund_id` is preferred when known because `GET /refunds/{id}` is
 * the simpler endpoint; the merchant-keyed lookup is the fallback for exactly
 * the case where we never learned dLocal's id.
 */
export async function reconcilePendingRefunds(options: { olderThanMinutes?: number } = {}): Promise<RefundSweepResult> {
  const olderThan = options.olderThanMinutes ?? 5;
  const result: RefundSweepResult = { checked: 0, settled: 0, stillPending: 0, unresolved: 0 };

  const config = dlocalConfig();
  if (!config.configured) return result;

  const rows = await query<{ id: string; provider_refund_id: string | null; order_refund_id: string }>(
    `SELECT r.id, r.provider_refund_id, r.order_refund_id
       FROM refunds r
       JOIN payments p ON p.id = r.payment_id
      WHERE r.status = 'PENDING'
        -- payins refunds only. A refund row against another provider cannot be
        -- read back through these endpoints, and polling payins for it would
        -- be asking the wrong company about an id it has never issued. No such
        -- row can exist today (reserveRefund refuses to create one) and this
        -- join is what keeps that true if Go ever gains refund support.
        AND p.provider = 'dlocal'
        AND r.created_at < now() - ($1 || ' minutes')::interval
      ORDER BY r.created_at ASC
      LIMIT 100`,
    [String(olderThan)],
  );

  for (const row of rows) {
    result.checked += 1;

    let snapshot: RefundSnapshot | null = null;
    try {
      if (row.provider_refund_id) {
        snapshot = snapshotFromRefund(await getRefund(row.provider_refund_id));
      } else {
        const found = await getOrderRefund(row.order_refund_id);
        if (found === null) {
          // A definite 404 on our own key: dLocal never created this refund, so
          // the request was lost on the way out rather than the reply on the way
          // back. Closing it frees the payment for another attempt — which the
          // partial unique index would otherwise refuse forever.
          await closePhantom(row.id);
          result.settled += 1;
          continue;
        }
        snapshot = snapshotFromOrderRefund(found);
      }
    } catch (error) {
      // A transport failure or an API error here is not an answer. Leave the
      // refund open and try again on the next sweep.
      result.unresolved += 1;
      console.warn(
        `[refunds] could not reconcile ${row.order_refund_id}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      continue;
    }

    // Per-row isolation, matching the expiry sweep. This loop is the only
    // thing that rescues a dropped notification, and a single row that throws
    // — a provider id colliding with one already recorded, a payload the
    // schema cannot take — must not stop every refund behind it from being
    // reconciled. It counts as unresolved, which is what it is.
    try {
      const applied = await withTransaction((tx) => applySnapshot(tx, row.id, snapshot, true));
      if (applied.ok && applied.settled) result.settled += 1;
      else result.stillPending += 1;
    } catch (error) {
      result.unresolved += 1;
      console.warn(
        `[refunds] could not settle ${row.order_refund_id}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  return result;
}

/** dLocal has no record of a refund we asked for. Close it so a retry is possible. */
async function closePhantom(refundId: string): Promise<void> {
  await withTransaction(async (tx) => {
    const row = await tx.queryMaybe<RefundRow>(
      `SELECT ${REFUND_COLUMNS} FROM refunds WHERE id = $1 AND status = 'PENDING' FOR UPDATE`,
      [refundId],
    );
    if (!row) return;

    await tx.query(
      `UPDATE refunds
          SET status = 'CANCELLED', settled_at = now(),
              provider_status_detail = $2, updated_at = now()
        WHERE id = $1`,
      [
        row.id,
        'dLocal has no record of this refund, so the request never arrived. Safe to raise again.',
      ],
    );
    await recordOrderEvent(tx, row.order_id, REFUND_EVENT.REJECTED, null, null, {
      refund_id: row.id,
      detail: 'not_found_at_provider',
    });
  });
}

/* --------------------------------------------------------------- reading -- */

/**
 * The ceiling, by order number.
 *
 * A second entry point to `refundableKobo` only because the admin page holds
 * an order number and has no transaction open. It runs the *same* expression
 * rather than a similar one on purpose: a form whose ceiling was derived
 * differently from the one `reserveRefund` enforces would sooner or later
 * offer the desk an amount the server then refuses, and the refusal would look
 * like a bug in the refund rather than a disagreement between two queries.
 *
 * Zero for an order that does not exist, which the page never asks about —
 * it has already 404'd by then.
 */
export async function refundCeilingFor(orderNumber: string): Promise<number> {
  const order = await queryMaybe<{ id: string }>(
    `SELECT id FROM orders WHERE order_number = $1`,
    [orderNumber],
  );
  if (order === null) return 0;
  return refundableKobo({ query }, order.id);
}

/** Every refund recorded against an order, newest first. */
export async function refundsForOrder(orderNumber: string): Promise<RefundView[]> {
  const rows = await query<RefundRow>(
    `SELECT ${REFUND_COLUMNS} FROM refunds
      WHERE order_id = (SELECT id FROM orders WHERE order_number = $1)
      ORDER BY created_at DESC`,
    [orderNumber],
  );
  return rows.map(toView);
}
