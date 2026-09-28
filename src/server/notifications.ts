/**
 * Transactional email: queueing and delivery.
 *
 * ── Why everything is queued first ────────────────────────────────────────
 *
 * The obvious implementation sends the mail at the moment the thing happens.
 * It is wrong in two directions at once. A customer pressing "Pay" would wait
 * on an SMTP handshake with a third party before seeing their own order, and a
 * transient SMTP failure during `createOrder` would either roll back a paid
 * order or be swallowed — losing the message with nothing recording that it was
 * ever owed.
 *
 * So `queueOrderEmail()` writes a `PENDING` row inside the caller's
 * transaction. If the order commits, the message is owed and the row proves
 * it; if the order rolls back, so does the row. Nothing is sent from a request
 * path. `deliverPending()` drains the queue afterwards — opportunistically via
 * `after()` once the response is flushed, and durably from
 * `POST /api/tasks/send-emails` on a schedule, which is what actually retries
 * a message the first attempt could not deliver.
 *
 * ── Why the payload is stored, not the order id ───────────────────────────
 *
 * The row carries a rendered-ready snapshot. A "payment received" email drained
 * an hour after a refund must still say what was true when the payment landed,
 * and re-reading the order at send time would quietly rewrite history.
 *
 * ── When SMTP is not configured ───────────────────────────────────────────
 *
 * Rows are still queued, and `deliverPending()` refuses to claim any of them.
 * They stay `PENDING`, visibly owed, and go out when a host is configured.
 * Nothing anywhere reports a message as sent that was not sent.
 */

import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import type { QueryResultRow } from 'pg';

import { brandConfig, emailConfig } from '@/lib/config';
import { isAuthEmailTemplate, renderAuthEmail } from '@/lib/auth-email';
import { formatDate } from '@/lib/dates';
import { query, type Tx } from '@/lib/db';
import {
  EMAIL_TEMPLATES,
  renderOrderEmail,
  type EmailBrand,
  type EmailTemplate,
  type OrderEmailPayload,
} from '@/lib/email';
import { FULFILMENT_STATE_LABELS, PAYMENT_STATE_LABELS } from '@/lib/order-state';
import type { OrderView } from '@/server/order-view';

export { EMAIL_TEMPLATE, type EmailTemplate } from '@/lib/email';

/** Anything that can run a statement: a transaction, or the pool. */
export type Executor = Pick<Tx, 'query'>;

/** Used when a caller has no transaction of its own to enlist in. */
const POOL: Executor = { query };

const CHANNEL = 'EMAIL';

const STATUS = {
  /** Owed, not yet attempted. */
  PENDING: 'PENDING',
  /** Claimed by a drain. A row stuck here is a crashed drain, not a lost mail. */
  SENDING: 'SENDING',
  SENT: 'SENT',
  /** Attempted and rejected. Retried by a later drain. */
  FAILED: 'FAILED',
  /** Never attempted, never will be: no address to send to. */
  SKIPPED: 'SKIPPED',
} as const;

/* ------------------------------------------------------------- payload -- */

/** Extra facts an event knows that the order row does not carry. */
export interface OrderEmailExtras {
  /** Deadline for a bank transfer. Only the awaiting-transfer email shows it. */
  transferDeadline?: Date | null;
  /**
   * The amount of *this* refund, in kobo — not the cumulative total refunded
   * against the order. Only the refund email shows it, and this is the figure
   * the customer needs: it is what will appear on their statement, and it is
   * what lets them recognise the credit. The running total lives on
   * `OrderView.refundedKobo` for anyone who needs it.
   */
  refundKobo?: number | null;
  /** Shop-supplied explanation, shown verbatim on cancellation. */
  reason?: string | null;
}

/**
 * Project an order into the serialisable shape the templates render.
 *
 * Dates are formatted here rather than at send time: the row is jsonb, a
 * `Date` would come back as a string anyway, and a queued message should not
 * change its wording because a server's locale changed between queue and drain.
 */
export function orderEmailPayload(
  order: OrderView,
  extras: OrderEmailExtras = {},
): OrderEmailPayload {
  const { url } = brandConfig();
  const { transferDeadline = null, refundKobo = null, reason = null } = extras;

  return {
    orderNumber: order.orderNumber,
    contactName: order.contactName,
    placedOn: formatDate(order.placedAt),
    currency: order.currency,
    subtotalKobo: order.subtotalKobo,
    discountKobo: order.discountKobo,
    deliveryKobo: order.deliveryKobo,
    taxKobo: order.taxKobo,
    totalKobo: order.totalKobo,
    promotionCode: order.promotionCode,
    items: order.items.map((item) => ({
      name: item.productName,
      variantName: item.variantName,
      sku: item.sku,
      quantity: item.quantity,
      unitPriceKobo: item.unitPriceKobo,
      lineTotalKobo: item.lineTotalKobo,
    })),
    paymentStatus: PAYMENT_STATE_LABELS[order.paymentState],
    fulfilmentStatus: FULFILMENT_STATE_LABELS[order.fulfilmentState],
    deliveryCity: order.deliveryAddress.city,
    deliveryState: order.deliveryAddress.state,
    estimatedFrom: order.estimatedFrom === null ? null : formatDate(order.estimatedFrom),
    estimatedTo: order.estimatedTo === null ? null : formatDate(order.estimatedTo),
    trackingNumber: order.trackingNumber,
    // Null when APP_URL is unset. The template then omits the button rather
    // than linking to a relative path no mail client can resolve.
    orderUrl: url === null ? null : `${url}/orders/${encodeURIComponent(order.orderNumber)}`,
    transferDeadline: transferDeadline === null ? null : formatDate(transferDeadline),
    refundKobo,
    reason,
  };
}

function emailBrand(): EmailBrand {
  const brand = brandConfig();
  return {
    name: brand.name,
    tagline: brand.tagline,
    supportEmail: brand.supportEmail,
    supportPhone: brand.supportPhone,
  };
}

/* -------------------------------------------------------------- queue --- */

/**
 * Find the address this order's mail goes to.
 *
 * `orders.guest_email` is written for signed-in customers too — it is the
 * address given for *this* order — but the column is nullable and the table
 * constraint only requires one of `user_id` or `guest_email`. So an order
 * created by some future admin path could carry an account and no address, and
 * falling back to the account's own email is both correct and the customer's
 * expectation.
 */
async function recipientFor(exec: Executor, order: OrderView): Promise<string | null> {
  if (order.contactEmail !== null && order.contactEmail.trim() !== '') {
    return order.contactEmail.trim();
  }
  if (order.userId === null) return null;
  const rows = await exec.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [
    order.userId,
  ]);
  return rows[0]?.email ?? null;
}

export interface QueuedEmail {
  queued: boolean;
  /** Why not, when `queued` is false. */
  reason: 'no-recipient' | null;
}

/**
 * Record that a message is owed.
 *
 * Pass the caller's `Tx` so the row shares the order's fate. Called without
 * one it uses the pool, which is right for events that are already committed
 * by the time they are noticed — a webhook, say.
 *
 * An order with no address anywhere is written as `SKIPPED` rather than
 * dropped. The shop should be able to see that a customer was never emailed.
 */
export async function queueOrderEmail(
  template: EmailTemplate,
  order: OrderView,
  options: { exec?: Executor; extras?: OrderEmailExtras } = {},
): Promise<QueuedEmail> {
  const exec = options.exec ?? POOL;
  const payload = orderEmailPayload(order, options.extras);
  const recipient = await recipientFor(exec, order);
  const { subject } = renderOrderEmail(template, payload, emailBrand());

  if (recipient === null) {
    await exec.query(
      `INSERT INTO notifications (user_id, channel, template, recipient, subject, payload, status, error)
       VALUES ($1, $2, $3, '', $4, $5::jsonb, $6, $7)`,
      [
        order.userId,
        CHANNEL,
        template,
        subject,
        JSON.stringify(payload),
        STATUS.SKIPPED,
        'No email address on the order or the account.',
      ],
    );
    return { queued: false, reason: 'no-recipient' };
  }

  await exec.query(
    `INSERT INTO notifications (user_id, channel, template, recipient, subject, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [order.userId, CHANNEL, template, recipient, subject, JSON.stringify(payload), STATUS.PENDING],
  );
  return { queued: true, reason: null };
}

/* ------------------------------------------------------------ delivery -- */

let transport: Transporter | null = null;

/**
 * The SMTP transport, built once.
 *
 * Auth is omitted entirely when no user is configured; passing `auth: {user:
 * undefined}` makes nodemailer attempt an AUTH command with empty credentials,
 * which some relays reject outright. Local relays that authenticate by network
 * position are a normal deployment.
 */
function transporter(): Transporter | null {
  const config = emailConfig();
  // `configured` already implies both, but narrowing them here is what lets
  // the send site treat `from` as a string rather than assert it.
  if (!config.configured || config.host === null || config.from === null) return null;
  if (transport !== null) return transport;

  transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...(config.user === null ? {} : { auth: { user: config.user, pass: config.pass ?? '' } }),
  });
  return transport;
}

/** Test seam: forget the memoised transport after configuration changes. */
export function resetEmailTransport(): void {
  transport = null;
}

interface ClaimedRow extends QueryResultRow {
  id: string;
  template: string;
  recipient: string;
  payload: unknown;
  /** Already incremented by the claim, so 1 on the first try. */
  attempts: number;
}

function isEmailTemplate(value: string): value is EmailTemplate {
  return (EMAIL_TEMPLATES as readonly string[]).includes(value) || isAuthEmailTemplate(value);
}

/**
 * Re-validate a payload read back out of jsonb.
 *
 * The row may have been written by an older deployment whose payload shape
 * differed. Rendering a partial object would produce an email full of
 * "undefined", so a row that cannot be read is failed with a reason instead.
 */
function readPayload(value: unknown): OrderEmailPayload | null {
  if (typeof value !== 'object' || value === null) return null;
  const p = value as Record<string, unknown>;
  const str = (k: string): boolean => typeof p[k] === 'string';
  const num = (k: string): boolean => typeof p[k] === 'number';
  const ok =
    str('orderNumber') &&
    str('contactName') &&
    str('placedOn') &&
    str('currency') &&
    num('subtotalKobo') &&
    num('discountKobo') &&
    num('deliveryKobo') &&
    num('taxKobo') &&
    num('totalKobo') &&
    str('paymentStatus') &&
    str('fulfilmentStatus') &&
    str('deliveryCity') &&
    str('deliveryState') &&
    Array.isArray(p.items);
  if (!ok) return null;

  // The optional fields are checked with `!== null` throughout the templates,
  // which is a claim that they are present-but-null rather than missing. That
  // holds for anything `orderEmailPayload()` wrote, but not necessarily for a
  // row written by an older deployment: jsonb has no undefined, so a field
  // that was undefined at queue time simply is not there on the way back.
  // Normalised here, at the boundary, so the renderer's contract is true.
  // Exactly the nullable fields of OrderEmailPayload. The rest are validated
  // as present above, so a missing one has already returned null.
  const optional = [
    'promotionCode',
    'estimatedFrom',
    'estimatedTo',
    'trackingNumber',
    'orderUrl',
    'transferDeadline',
    'refundKobo',
    'reason',
  ] as const;
  const filled: Record<string, unknown> = { ...p };
  for (const key of optional) {
    if (filled[key] === undefined) filled[key] = null;
  }
  return filled as unknown as OrderEmailPayload;
}

/**
 * How many times a message is retried before it is left alone.
 *
 * With `RETRY_BASE_MINUTES` doubling, six attempts span roughly five hours —
 * long enough to ride out a relay outage, short enough that a genuinely
 * undeliverable address stops being hammered within a working day. A row that
 * exhausts them stays FAILED with its last error and waits for a human; see
 * `db/migrations/0007_notification_retries.sql`.
 */
export const MAX_ATTEMPTS = 6;
const RETRY_BASE_MINUTES = 5;

/**
 * How long to wait before attempt `attempts + 1`, given how many have been
 * made. Exported because the schedule is a decision worth testing on its own:
 * it is the difference between riding out a ten-minute relay outage and
 * hammering a dead address a thousand times a day.
 *
 * 5, 10, 20, 40, 80, 160 minutes — about five hours across `MAX_ATTEMPTS`.
 */
export function retryDelayMinutes(attempts: number): number {
  return RETRY_BASE_MINUTES * 2 ** Math.max(0, attempts - 1);
}

export interface DeliveryResult {
  configured: boolean;
  claimed: number;
  sent: number;
  failed: number;
  /** Rows that have used every attempt and are no longer being retried. */
  abandoned: number;
}

/**
 * Send up to `limit` queued messages.
 *
 * The claim is a single atomic `UPDATE ... RETURNING` over `FOR UPDATE SKIP
 * LOCKED`, so two drains running at once — the `after()` hook and the cron
 * sweep, which will overlap — take disjoint sets and no customer is emailed
 * twice. Sending happens after the claim commits, never while holding a lock,
 * because an SMTP handshake can take seconds.
 *
 * A crash between claim and result leaves rows in `SENDING`. That is the
 * deliberate trade: a message that may not have been sent stays visible rather
 * than being retried blindly into a duplicate.
 */
export async function deliverPending(limit = 20): Promise<DeliveryResult> {
  const mailer = transporter();
  if (mailer === null) {
    // Nothing is claimed. Rows stay PENDING and stay owed.
    return { configured: false, claimed: 0, sent: 0, failed: 0, abandoned: 0 };
  }

  const claimed = await query<ClaimedRow>(
    `UPDATE notifications SET status = $1, attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM notifications
         WHERE channel = $2
           AND status IN ($3, $4)
           AND attempts < $5
           AND (next_attempt_at IS NULL OR next_attempt_at <= now())
         ORDER BY created_at
         LIMIT $6
         FOR UPDATE SKIP LOCKED
      )
      RETURNING id, template, recipient, payload, attempts`,
    [STATUS.SENDING, CHANNEL, STATUS.PENDING, STATUS.FAILED, MAX_ATTEMPTS, limit],
  );

  const config = emailConfig();
  // Narrowed once, outside the loop: `transporter()` has already refused to
  // exist without it, so reaching here means it is set.
  const sender = config.from ?? '';
  const brand = emailBrand();
  let sent = 0;
  let failed = 0;
  let abandoned = 0;

  for (const row of claimed) {
    if (isAuthEmailTemplate(row.template)) {
      try {
        const message = renderAuthEmail(row.template, row.payload, brand);
        await mailer.sendMail({ from: sender, to: row.recipient, subject: message.subject, text: message.text, html: message.html, ...(config.replyTo === null ? {} : { replyTo: config.replyTo }) });
        await query(`UPDATE notifications SET status = $1, sent_at = now(), error = NULL WHERE id = $2`, [STATUS.SENT, row.id]);
        sent += 1;
      } catch (error) {
        failed += 1;
        if (row.attempts >= MAX_ATTEMPTS) abandoned += 1;
        await markFailed(row.id, error instanceof Error ? error.message : 'Send failed.', row.attempts);
      }
      continue;
    }

    const payload = readPayload(row.payload);
    if (payload === null || !isEmailTemplate(row.template)) {
      // Nothing about this row will improve on a retry, so it is spent
      // immediately rather than failing slowly six times over five hours.
      failed += 1;
      abandoned += 1;
      await markFailed(row.id, 'Unreadable notification payload or unknown template.', MAX_ATTEMPTS, {
        spend: true,
      });
      continue;
    }

    // Rendering sits in its own guard, outside the send. A template that
    // throws on some payload is deterministic — retrying it six times over
    // five hours cannot help — and, more importantly, an uncaught throw here
    // would abort the whole drain and strand every row this batch has already
    // moved into SENDING. One bad message must cost one message.
    let message;
    try {
      message = renderOrderEmail(row.template, payload, brand);
    } catch (error) {
      failed += 1;
      abandoned += 1;
      await markFailed(
        row.id,
        `Could not render: ${error instanceof Error ? error.message : 'unknown error'}`,
        MAX_ATTEMPTS,
        { spend: true },
      );
      continue;
    }

    try {
      await mailer.sendMail({
        from: sender,
        to: row.recipient,
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(config.replyTo === null ? {} : { replyTo: config.replyTo }),
      });
      await query(`UPDATE notifications SET status = $1, sent_at = now(), error = NULL WHERE id = $2`, [
        STATUS.SENT,
        row.id,
      ]);
      sent += 1;
    } catch (error) {
      failed += 1;
      if (row.attempts >= MAX_ATTEMPTS) abandoned += 1;
      // The message, never the transport config — a bad-credentials error can
      // echo the username back, and this string is stored and shown in admin.
      await markFailed(row.id, error instanceof Error ? error.message : 'Send failed.', row.attempts);
    }
  }

  if (abandoned > 0) {
    console.warn(
      `[email] ${abandoned} message(s) have used all ${MAX_ATTEMPTS} attempts and will not ` +
        'be retried. Query notifications WHERE status = \'FAILED\' AND attempts >= 6.',
    );
  }

  return { configured: true, claimed: claimed.length, sent, failed, abandoned };
}

/**
 * Record a failure and decide when — or whether — to try again.
 *
 * Backoff is exponential on the attempt count, so a relay that is down for ten
 * minutes costs two retries rather than a hundred. Past `MAX_ATTEMPTS` the
 * timestamp stops mattering: the claim query filters on the counter, and the
 * row is simply never picked up again.
 */
async function markFailed(
  id: string,
  reason: string,
  attempts: number,
  options: { spend?: boolean } = {},
): Promise<void> {
  const delayMinutes = retryDelayMinutes(attempts);

  // `spend` writes the counter as well as the timestamp. Passing MAX_ATTEMPTS
  // in alone would only push the next attempt far out, not stop it — the claim
  // filters on `attempts`, so a row that can never succeed has to have the
  // counter actually set or it comes back round for ever.
  if (options.spend === true) {
    await query(
      `UPDATE notifications
          SET status = $1, error = $2, attempts = $3,
              next_attempt_at = now() + ($4 || ' minutes')::interval
        WHERE id = $5`,
      [STATUS.FAILED, reason.slice(0, 500), MAX_ATTEMPTS, String(delayMinutes), id],
    );
    return;
  }

  await query(
    `UPDATE notifications
        SET status = $1, error = $2, next_attempt_at = now() + ($3 || ' minutes')::interval
      WHERE id = $4`,
    [STATUS.FAILED, reason.slice(0, 500), String(delayMinutes), id],
  );
}
