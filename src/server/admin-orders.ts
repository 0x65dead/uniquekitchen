/**
 * The order desk: everything staff do to an order after it exists.
 *
 * Two jobs. `listOrders` is the queue staff work from, and
 * `advanceFulfilment` is the single writer that moves an order along it.
 *
 * ── Why one writer ────────────────────────────────────────────────────────
 *
 * A fulfilment change is never just a column. Marking an order SHIPPED owes
 * the customer an email; marking it CANCELLED owes them an email *and* owes
 * the warehouse its units back; every change owes the audit trail a row naming
 * who did it. Those four things have to happen together or not at all, which
 * is why they live inside one transaction in one function rather than being
 * assembled by each route that wants to change a status.
 *
 * ── Authorisation is asserted twice, on purpose ───────────────────────────
 *
 * The route guard (`requireStaff`) is the control. The `isStaff` check below
 * is a second latch on the same door: this module can update any order in the
 * system, and the cost of the one future caller that forgets the guard is a
 * customer moving their own order to DELIVERED. Taking a `SessionUser` rather
 * than an id makes the check possible at all — you cannot call this without
 * having resolved a real session first.
 *
 * ── Stock, and why cancelling is not one rule ─────────────────────────────
 *
 * Where an order's units are depends entirely on its *payment* state, not its
 * fulfilment state:
 *
 *   payment open (PENDING/PROCESSING/AWAITING_TRANSFER)
 *       units sit in `reserved`. Cancelling releases the reservation.
 *   payment arrived (PAID and the refund states)
 *       `commit_stock` already turned the reservation into a real decrement.
 *       There is nothing to release; the units have to be added back.
 *   payment dead (EXPIRED/FAILED/CANCELLED)
 *       the expiry sweep already released them. Touching stock here would
 *       release a second time.
 *
 * One rule for all three would be wrong in two of them, and wrong silently —
 * `release_stock` floors at zero, so applying it to a paid order changes
 * nothing visible while leaving the shop permanently short of every cancelled
 * order's units. `stockCorrection` below is that decision, in one place.
 */

import { withTransaction, query, type Tx } from '@/lib/db';
import { koboFromDb } from '@/lib/money';
import { normaliseOrderNumber } from '@/lib/order-number';
import {
  allowedFulfilmentTargets,
  canTransitionFulfilment,
  paymentMoneyArrived,
  OPEN_PAYMENT_STATES,
  FULFILMENT_STATES,
  PAYMENT_STATES,
  type FulfilmentState,
  type PaymentState,
} from '@/lib/order-state';

import { EMAIL_TEMPLATE, queueOrderEmail, type EmailTemplate } from './notifications';
import { recordOrderEvent } from './order-events';
import { findOrder } from './order-view';
import { isStaff, type SessionUser } from './session';

/* ------------------------------------------------------------- listing -- */

export interface AdminOrderRow {
  orderNumber: string;
  placedAt: Date;
  paidAt: Date | null;
  customerName: string;
  customerEmail: string | null;
  paymentState: PaymentState;
  fulfilmentState: FulfilmentState;
  totalKobo: number;
  currency: string;
  itemCount: number;
  destination: string;
  trackingNumber: string | null;
  /** True when the customer checked out without an account. */
  guest: boolean;
}

export interface OrderListFilters {
  paymentState?: PaymentState | null;
  fulfilmentState?: FulfilmentState | null;
  /** Order number, customer name or email. Matched loosely. */
  search?: string | null;
  page?: number;
}

export interface OrderListPage {
  rows: AdminOrderRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export const ORDER_PAGE_SIZE = 25;

interface OrderListDbRow {
  order_number: string;
  placed_at: Date;
  paid_at: Date | null;
  contact_name: string | null;
  contact_email: string | null;
  user_id: string | null;
  payment_state: PaymentState;
  fulfilment_state: FulfilmentState;
  total_kobo: string;
  currency: string;
  item_count: string;
  city: string | null;
  state: string | null;
  tracking_number: string | null;
  total_rows: string;
}

/**
 * `%` and `_` are wildcards to `LIKE`. A customer searching for a literal
 * underscore should not get every row, and a `\` in the box should not break
 * the pattern — escape the escape first or the other two replacements reopen it.
 */
function likeLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/[%_]/g, (char) => `\\${char}`);
}

function isPaymentState(value: unknown): value is PaymentState {
  return typeof value === 'string' && (PAYMENT_STATES as readonly string[]).includes(value);
}

function isFulfilmentState(value: unknown): value is FulfilmentState {
  return typeof value === 'string' && (FULFILMENT_STATES as readonly string[]).includes(value);
}

/** Narrow an untrusted query-string value, or null. Exported for the routes. */
export function parsePaymentFilter(value: unknown): PaymentState | null {
  return isPaymentState(value) ? value : null;
}

export function parseFulfilmentFilter(value: unknown): FulfilmentState | null {
  return isFulfilmentState(value) ? value : null;
}

/**
 * One page of the order queue, newest first.
 *
 * The count comes back as a window function on the same query rather than a
 * second `SELECT count(*)`. Two statements would be two snapshots — an order
 * placed between them shows up as a page of 25 rows out of a total of 26 that
 * never quite adds up — and it doubles the work of the filter.
 */
export async function listOrders(filters: OrderListFilters = {}): Promise<OrderListPage> {
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const offset = (page - 1) * ORDER_PAGE_SIZE;

  const search = (filters.search ?? '').trim();
  // A staff member pasting "uk-24092026-3" should find it, and so should one
  // typing the bare "24092026-3". `normaliseOrderNumber` handles the first;
  // the raw string covers names, emails and partial numbers.
  const asOrderNumber = normaliseOrderNumber(search);
  const pattern = search === '' ? null : `%${likeLiteral(search)}%`;

  const rows = await query<OrderListDbRow>(
    `SELECT o.order_number,
            o.placed_at,
            o.paid_at,
            coalesce(o.contact_name, u.full_name)   AS contact_name,
            coalesce(o.guest_email, u.email)        AS contact_email,
            o.user_id,
            o.payment_state,
            o.fulfilment_state,
            o.total_kobo::text                      AS total_kobo,
            o.currency,
            o.tracking_number,
            o.delivery_address ->> 'city'           AS city,
            o.delivery_address ->> 'state'          AS state,
            (SELECT coalesce(sum(oi.quantity), 0)
               FROM order_items oi
              WHERE oi.order_id = o.id)::text       AS item_count,
            count(*) OVER ()::text                  AS total_rows
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
      WHERE ($1::payment_state IS NULL OR o.payment_state = $1)
        AND ($2::fulfilment_state IS NULL OR o.fulfilment_state = $2)
        AND ($3::text IS NULL
             OR o.order_number = $4
             OR o.order_number ILIKE $3 ESCAPE '\\'
             OR coalesce(o.contact_name, u.full_name) ILIKE $3 ESCAPE '\\'
             OR coalesce(o.guest_email, u.email) ILIKE $3 ESCAPE '\\')
      ORDER BY o.placed_at DESC, o.order_number DESC
      LIMIT $5 OFFSET $6`,
    [
      filters.paymentState ?? null,
      filters.fulfilmentState ?? null,
      pattern,
      asOrderNumber,
      ORDER_PAGE_SIZE,
      offset,
    ],
  );

  const total = rows.length === 0 ? 0 : Number(rows[0]?.total_rows ?? 0);

  return {
    rows: rows.map((row) => ({
      orderNumber: row.order_number,
      placedAt: row.placed_at,
      paidAt: row.paid_at,
      customerName: row.contact_name ?? 'Unknown',
      customerEmail: row.contact_email,
      paymentState: row.payment_state,
      fulfilmentState: row.fulfilment_state,
      totalKobo: koboFromDb(row.total_kobo),
      currency: row.currency,
      itemCount: Number(row.item_count),
      destination: [row.city, row.state].filter((part) => part !== null && part !== '').join(', '),
      trackingNumber: row.tracking_number,
      guest: row.user_id === null,
    })),
    total,
    page,
    pageSize: ORDER_PAGE_SIZE,
    pageCount: Math.max(1, Math.ceil(total / ORDER_PAGE_SIZE)),
  };
}

/* --------------------------------------------------------- transitions -- */

/**
 * The email a state owes the customer, if any.
 *
 * ── Why PROCESSING carries the confirmation ──────────────────────────────
 *
 * CONFIRMED is not a staff action. The paid webhook sets it itself, in the
 * same statement that sets `payment_state = 'PAID'`, and sends
 * `payment.succeeded` — so by the time an order reaches this desk it is
 * already CONFIRMED and the customer has already been told their money
 * arrived. Queueing `order.confirmed` there too would be two emails about one
 * moment, and moving an order *to* CONFIRMED is something that can never
 * happen here anyway.
 *
 * The moment `order.confirmed` actually describes — "your order has been
 * accepted and is being prepared" — is a person at the desk taking the order
 * on, which is PROCESSING. So that is where it is sent from.
 *
 * READY_TO_SHIP stays silent: it means a box is sitting on a shelf waiting for
 * a courier, which is true of every order for a few hours and is not news.
 * RETURNED stays silent here too, and deliberately: it owes a refund email,
 * not a fulfilment one, and `server/refunds.ts` already queues
 * ORDER_REFUNDED at the moment the money actually goes back. Adding RETURNED
 * to this table would send that mail when a staff member sets the state —
 * which is a warehouse fact, not a payment one — and the customer would be
 * told they had been refunded before any refund existed. Marking an order
 * RETURNED and refunding it are two separate actions on the admin page for
 * exactly that reason.
 */
const FULFILMENT_EMAILS: Partial<Record<FulfilmentState, EmailTemplate>> = {
  PROCESSING: EMAIL_TEMPLATE.ORDER_CONFIRMED,
  SHIPPED: EMAIL_TEMPLATE.ORDER_SHIPPED,
  OUT_FOR_DELIVERY: EMAIL_TEMPLATE.ORDER_OUT_FOR_DELIVERY,
  DELIVERED: EMAIL_TEMPLATE.ORDER_DELIVERED,
  CANCELLED: EMAIL_TEMPLATE.ORDER_CANCELLED,
};

export interface FulfilmentChange {
  orderNumber: string;
  to: FulfilmentState;
  actor: SessionUser;
  /** Stored when moving to SHIPPED. Ignored elsewhere. */
  trackingNumber?: string | null;
  /** Staff note. Recorded on the event, and shown to the customer on cancellation. */
  note?: string | null;
}

export type FulfilmentFailure =
  | 'forbidden'
  | 'not-found'
  | 'invalid-transition'
  | 'database-unavailable';

export type FulfilmentResult =
  | {
      ok: true;
      from: FulfilmentState;
      to: FulfilmentState;
      /** False when the state was already `to` — a resubmitted form. */
      changed: boolean;
      emailQueued: boolean;
    }
  | {
      ok: false;
      reason: FulfilmentFailure;
      message: string;
      /** Populated on `invalid-transition` so the caller can say what is possible. */
      allowed?: FulfilmentState[];
    };

interface OrderLockRow {
  id: string;
  order_number: string;
  payment_state: PaymentState;
  fulfilment_state: FulfilmentState;
}

/**
 * Move an order to a new fulfilment state, with everything that owes.
 *
 * Returns a result rather than throwing for the things that legitimately
 * happen — an order number that does not exist, a transition the state machine
 * forbids — because every one of those is a message a staff member needs to
 * read, not a 500. Genuine faults still throw.
 */
export async function advanceFulfilment(change: FulfilmentChange): Promise<FulfilmentResult> {
  if (!isStaff(change.actor)) {
    return { ok: false, reason: 'forbidden', message: 'Staff access is required.' };
  }

  const orderNumber = normaliseOrderNumber(change.orderNumber);
  if (orderNumber === null) {
    return { ok: false, reason: 'not-found', message: 'That order number is not one of ours.' };
  }

  return withTransaction(async (tx) => {
    // Locked for the whole transition. Without it two staff members clicking
    // at once both read UNFULFILLED, both pass the transition check, and the
    // customer gets two "confirmed" emails for one order.
    const order = await tx.queryOne<OrderLockRow>(
      `SELECT id, order_number, payment_state, fulfilment_state
         FROM orders
        WHERE order_number = $1
          FOR UPDATE`,
      [orderNumber],
    );

    if (order === null) {
      return { ok: false, reason: 'not-found', message: `No order ${orderNumber}.` };
    }

    const from = order.fulfilment_state;
    const { to } = change;

    // Already there. Idempotent rather than an error: the usual cause is a
    // double-submitted form or a back button, and re-queueing the email would
    // be a worse answer than doing nothing.
    if (from === to) {
      return { ok: true, from, to, changed: false, emailQueued: false };
    }

    if (!canTransitionFulfilment(from, to, order.payment_state)) {
      return {
        ok: false,
        reason: 'invalid-transition',
        message:
          from === 'UNFULFILLED' && order.payment_state !== 'PAID' && to !== 'CANCELLED'
            ? 'Goods cannot move before payment is confirmed.'
            : `An order cannot go from ${from} to ${to}.`,
        allowed: allowedFulfilmentTargets(from, order.payment_state),
      };
    }

    const note = (change.note ?? '').trim() === '' ? null : (change.note ?? '').trim();
    const tracking =
      to === 'SHIPPED' && (change.trackingNumber ?? '').trim() !== ''
        ? (change.trackingNumber ?? '').trim()
        : null;

    await tx.query(
      // Both uses of $1 carry the same explicit cast. Without it Postgres
      // deduces `fulfilment_state` from the assignment and `text` from the
      // comparison, and refuses the statement outright.
      `UPDATE orders
          SET fulfilment_state = $1::fulfilment_state,
              tracking_number  = coalesce($2, tracking_number),
              cancelled_at     = CASE WHEN $1::fulfilment_state = 'CANCELLED'
                                      THEN now() ELSE cancelled_at END,
              updated_at       = now()
        WHERE id = $3`,
      [to, tracking, order.id],
    );

    const restored = await stockCorrection(tx, order, to, change.actor.id);

    await recordOrderEvent(
      tx,
      order.id,
      'fulfilment.changed',
      from,
      to,
      {
        tracking_number: tracking,
        stock: restored,
        actor_email: change.actor.email,
      },
      { id: change.actor.id, message: note },
    );

    // Read back through `tx`. A view read from the pool would still report the
    // pre-transition status, and the email would tell the customer their order
    // had been confirmed while announcing it as unfulfilled.
    const template = FULFILMENT_EMAILS[to];
    let emailQueued = false;
    if (template !== undefined) {
      const view = await findOrder(order.order_number, tx);
      if (view !== null) {
        const queued = await queueOrderEmail(template, view, {
          exec: tx,
          // Only cancellation renders a reason. Passing the note on every
          // template would be harmless but dishonest about what is read.
          extras: to === 'CANCELLED' ? { reason: note } : {},
        });
        emailQueued = queued.queued;
      }
    }

    return { ok: true, from, to, changed: true, emailQueued };
  });
}

/* --------------------------------------------------------------- stock -- */

type StockOutcome = 'returned' | 'released' | 'none';

/**
 * Put an order's units back where they belong, if they need putting back.
 *
 * See the note at the top of this file: which correction is right depends on
 * the payment state, and applying the wrong one fails silently.
 */
async function stockCorrection(
  tx: Tx,
  order: OrderLockRow,
  to: FulfilmentState,
  actorId: string,
): Promise<StockOutcome> {
  if (to !== 'CANCELLED' && to !== 'RETURNED') return 'none';

  const lines = await tx.query<{ inventory_id: string; quantity: number }>(
    `SELECT i.id AS inventory_id, oi.quantity
       FROM order_items oi
       JOIN inventory i
         ON i.product_id = oi.product_id
        AND i.variant_id IS NOT DISTINCT FROM oi.variant_id
      WHERE oi.order_id = $1`,
    [order.id],
  );
  if (lines.length === 0) return 'none';

  if (paymentMoneyArrived(order.payment_state)) {
    for (const line of lines) {
      await tx.query(`SELECT return_stock($1, $2)`, [line.inventory_id, line.quantity]);
      // Movements are the stock ledger. `commit_stock`'s caller writes the SALE
      // row; this is its reversal, and leaving it out would make the ledger
      // stop reconciling with `quantity` the first time anything is cancelled.
      await tx.query(
        `INSERT INTO inventory_movements (inventory_id, delta, reason, order_id, actor_id, note)
         VALUES ($1, $2, 'RETURN', $3, $4, $5)`,
        [
          line.inventory_id,
          line.quantity,
          order.id,
          actorId,
          `Order ${order.order_number} ${to === 'CANCELLED' ? 'cancelled' : 'returned'}`,
        ],
      );
    }
    return 'returned';
  }

  if (OPEN_PAYMENT_STATES.includes(order.payment_state)) {
    for (const line of lines) {
      await tx.query(`SELECT release_stock($1, $2)`, [line.inventory_id, line.quantity]);
    }
    return 'released';
  }

  // EXPIRED, FAILED, CANCELLED payment: the sweep already released these.
  return 'none';
}
