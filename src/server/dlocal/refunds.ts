/**
 * Typed dLocal refund operations — server only.
 *
 * Refunds are separated from payments because they settle differently, and the
 * difference is the whole reason this file is careful:
 *
 *  1. **A refund is not done when the API says `SUCCESS`.** dLocal's own
 *     documentation states that "for cash and bank transfer refunds, you will
 *     get a `PENDING` status when calling the Make a refunds API", and that
 *     where the buyer's bank details are missing dLocal *emails them* to
 *     collect them. So the response to `POST /refunds` is the request being
 *     accepted; the money landing is a separate, later event.
 *
 *  2. **`POST /refunds` is not retryable and we must be able to ask about it.**
 *     If the response is lost we cannot know whether a refund was created, and
 *     re-sending risks refunding twice. `order_refund_id` — documented as "ID
 *     given by the merchant in their system" — is written to our database
 *     before the call and read back through `GET /orders/refunds/{id}`. That
 *     endpoint is the refund analogue of `findPaymentByOrderId`.
 *
 *  3. **The two read endpoints swap the meaning of `id`.** In `POST /refunds`
 *     and in `GET /refunds/{refund_id}`, `id` is dLocal's refund id. In
 *     `GET /orders/refunds/{order_refund_id}`, `id` is *our* key and dLocal's
 *     id moves to `refund_id` — verified from the OpenAPI example, where `id`
 *     is `LDMYZ5mtmsRef` and `refund_id` is `REF-4-8b885de9-…`. Reusing one
 *     schema for both would store our own id as the provider's, and the
 *     reconciler would then poll an id dLocal has never heard of. Hence two
 *     schemas and one normalising accessor.
 *
 * Nothing here is written from inference. Every field, endpoint and status
 * below is quoted in `docs/DLOCAL-VERIFIED.md` §9, which is the rule that
 * governs this directory.
 */

import { z } from 'zod';

import { koboToProviderAmount } from '@/lib/money';

import { dlocalCall, DlocalApiError } from './client';
import { optionalText, providerDate, statusCode } from './fields';

/* ------------------------------------------------------------- statuses -- */

/**
 * The documented refund status vocabulary.
 *
 * Verified from `docs/dlocal-reference/archived-make-a-test-payment.txt`:
 * "To test other statuses, you can use the below PATCH method to force a
 * refund to update to another status (SUCCESS, REJECTED, or CANCELLED)" —
 * against a refund that must be `PENDING` to be forced. Four values, no more.
 *
 * Parsed as a plain string rather than a Zod enum for the same reason payment
 * statuses are: an unknown status must not throw inside a webhook, because
 * dLocal would then retry a notification we can never accept.
 */
export const REFUND_STATUS = {
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
} as const;

export type RefundStatus = (typeof REFUND_STATUS)[keyof typeof REFUND_STATUS];

/**
 * The outcomes a refund status can mean to us.
 *
 * A closed union so a `switch` over it fails to typecheck when a case is
 * missed. `unknown` is its own outcome, not folded into `pending`: a pending
 * refund is money on its way, whereas an unknown status means dLocal has said
 * something this code was not written to understand. Both leave the refund
 * open, but only one of them is worth alerting a human about.
 *
 * Deliberately branches on the **status string only**. dLocal documents a
 * numeric `status_code` table for payments; no such table for refunds appears
 * in any source we hold — only `status_code: 200` alongside `SUCCESS`. So the
 * code is stored and never read, rather than guessed at.
 */
export type RefundStatusClass = 'pending' | 'succeeded' | 'failed' | 'unknown';

export function classifyRefundStatus(status: string): RefundStatusClass {
  switch (status) {
    case REFUND_STATUS.PENDING:
      return 'pending';
    case REFUND_STATUS.SUCCESS:
      return 'succeeded';
    case REFUND_STATUS.REJECTED:
    case REFUND_STATUS.CANCELLED:
      return 'failed';
    default:
      return 'unknown';
  }
}

/* -------------------------------------------------------------- schemas -- */

/**
 * A dLocal refund object: the `POST /refunds` response, the
 * `GET /refunds/{refund_id}` response, and the asynchronous notification body,
 * which the documentation describes as carrying "some of them included in The
 * Refund Object parameters" with the warning that "not all of them are
 * necessarily sent".
 *
 * Only `id` and `status` are required. Both are load-bearing — an object with
 * neither leaves us unable to correlate or to decide anything — and both appear
 * in every documented example. `amount` is *not* required here although it is
 * in `dlocalPaymentSchema`: the notification example includes it, but "not all
 * of them are necessarily sent" is an explicit warning, and our own
 * `refunds.amount_kobo` is the amount we act on regardless.
 */
export const dlocalRefundSchema = z
  .object({
    /** dLocal's refund id. */
    id: z.string().min(1),
    payment_id: optionalText,
    /** The key we sent. Our correlation handle. */
    order_refund_id: optionalText,
    /** Major units with decimals, e.g. `803.04`. Never kobo. */
    amount: z.number().optional(),
    currency: optionalText,
    status: z.string().min(1),
    status_code: statusCode,
    status_detail: optionalText,
    /**
     * Documented but of unstated scope — nothing in any source says whether
     * this is the amount of *this* refund or the cumulative total refunded
     * against the payment. It is therefore never used to compute our running
     * total; it is recorded in the event payload as evidence only.
     */
    amount_refunded: z.number().optional(),
    created_date: providerDate,
    notification_url: optionalText,
  })
  .passthrough();

export type DlocalRefund = z.infer<typeof dlocalRefundSchema>;

/**
 * The `GET /orders/refunds/{order_refund_id}` response, where the roles of the
 * two ids are reversed: `id` holds the merchant key and `refund_id` holds
 * dLocal's. See the module header.
 */
export const dlocalOrderRefundSchema = z
  .object({
    /** *Our* `order_refund_id`, echoed back. */
    id: z.string().min(1),
    /** dLocal's refund id. Optional because the schema does not require it. */
    refund_id: optionalText,
    payment_id: optionalText,
    amount: z.number().optional(),
    currency: optionalText,
    status: z.string().min(1),
    status_code: statusCode,
    status_detail: optionalText,
    amount_refunded: z.number().optional(),
    created_date: providerDate,
    description: optionalText,
    notification_url: optionalText,
  })
  .passthrough();

export type DlocalOrderRefund = z.infer<typeof dlocalOrderRefundSchema>;

/**
 * One shape for both read endpoints, with the id confusion resolved once.
 *
 * `providerRefundId` is always dLocal's and `orderRefundId` is always ours, no
 * matter which endpoint the value came from. Callers never touch `.id`.
 */
export interface RefundSnapshot {
  providerRefundId: string | undefined;
  orderRefundId: string | undefined;
  status: string;
  statusCode: string | null;
  statusDetail: string | undefined;
  raw: Record<string, unknown>;
}

export function snapshotFromRefund(refund: DlocalRefund): RefundSnapshot {
  return {
    providerRefundId: refund.id,
    orderRefundId: refund.order_refund_id,
    status: refund.status,
    statusCode: refund.status_code,
    statusDetail: refund.status_detail,
    raw: refund as Record<string, unknown>,
  };
}

export function snapshotFromOrderRefund(refund: DlocalOrderRefund): RefundSnapshot {
  return {
    providerRefundId: refund.refund_id,
    orderRefundId: refund.id,
    status: refund.status,
    statusCode: refund.status_code,
    statusDetail: refund.status_detail,
    raw: refund as Record<string, unknown>,
  };
}

/* -------------------------------------------------------------- requests -- */

export interface CreateRefundInput {
  /** dLocal's payment id being refunded. */
  paymentId: string;
  /**
   * Our own key for this refund, written to the database before the call so a
   * lost response is recoverable. Max length 125 per the OpenAPI document.
   */
  orderRefundId: string;
  /**
   * Omit to refund the full payment — "if no amount is specified, the total
   * payment amount is refunded". We always send it: a partial refund needs it,
   * and sending the exact figure for a full one keeps a single code path whose
   * amount is auditable against `refunds.amount_kobo`.
   */
  amountKobo: number;
  /** Required whenever `amount` is present. */
  currency: string;
  notificationUrl: string;
}

interface DlocalRefundRequestBody {
  payment_id: string;
  amount: number;
  currency: string;
  notification_url: string;
  order_refund_id: string;
}

/**
 * Builds the refund request body.
 *
 * Exported so the field set can be asserted without credentials or network.
 * What it deliberately does *not* send is as important as what it does: none of
 * the `beneficiary_name`/`bank`/`bank_account`/`bank_branch` fields are
 * populated, because this application does not hold the customer's bank
 * details and inventing them is not an option. The documented consequence is
 * that dLocal emails the buyer to collect them, which is why the admin copy
 * says a refund can take days.
 */
export function buildRefundBody(input: CreateRefundInput): DlocalRefundRequestBody {
  return {
    payment_id: input.paymentId,
    amount: koboToProviderAmount(input.amountKobo),
    currency: input.currency,
    notification_url: input.notificationUrl,
    order_refund_id: input.orderRefundId,
  };
}

/* ------------------------------------------------------------ operations -- */

/**
 * Requests a refund.
 *
 * Never retried on a transport failure — see `dlocalCall`. If this throws
 * `DlocalTransportError` the refund may or may not exist, and the only safe
 * recovery is `getOrderRefund(orderRefundId)`. Re-sending would risk paying the
 * customer twice.
 *
 * A `SUCCESS` in the response is the request being accepted, not the money
 * having landed. Admin UI must not present it as done.
 */
export async function createRefund(input: CreateRefundInput): Promise<DlocalRefund> {
  const { data } = await dlocalCall<unknown>({
    method: 'POST',
    path: '/refunds',
    body: buildRefundBody(input),
    retryable: false,
  });
  return dlocalRefundSchema.parse(data);
}

/** Reads a refund back by dLocal's id. Cheap; safe to poll. */
export async function getRefund(refundId: string): Promise<DlocalRefund> {
  const { data } = await dlocalCall<unknown>({
    method: 'GET',
    path: `/refunds/${encodeURIComponent(refundId)}`,
    retryable: true,
  });
  return dlocalRefundSchema.parse(data);
}

/**
 * Looks a refund up by the key *we* chose, returning `null` when there is none.
 *
 * The recovery path for a `POST /refunds` whose response we never saw. A 404
 * here is a definite answer that no refund was created and the request may
 * safely be re-sent — which is the only way to distinguish that from a refund
 * we simply failed to record.
 */
export async function getOrderRefund(orderRefundId: string): Promise<DlocalOrderRefund | null> {
  try {
    const { data } = await dlocalCall<unknown>({
      method: 'GET',
      path: `/orders/refunds/${encodeURIComponent(orderRefundId)}`,
      retryable: true,
    });
    return dlocalOrderRefundSchema.parse(data);
  } catch (error) {
    if (error instanceof DlocalApiError && error.isNotFound) return null;
    throw error;
  }
}

/* --------------------------------------------------------- notifications -- */

/**
 * Tells a refund notification apart from a payment notification.
 *
 * Both arrive at the same URL — `notification_url` is per-request and we send
 * one endpoint for both — so the body is the only discriminator available.
 *
 * The test is the presence of `payment_id`. That is source-backed rather than
 * inferred: `payment_id` appears nowhere in the payment notification
 * documentation (`archived-receive-notifications.txt`), and every documented
 * refund body carries one. Notably it is *not* a prefix check on the id: real
 * refund ids in dLocal's own examples include `REF42342`, `R-462778-…`,
 * `REF-4-8b885de9-…` and `LDMYZ5mtmsRef`, so any prefix rule would be a guess
 * that fails on the fourth shape.
 *
 * This must be evaluated **before** `dlocalPaymentSchema` sees the body: a
 * refund notification parses cleanly as a payment (it has `id`, `amount`,
 * `currency` and `status`), and would otherwise be applied to the payment whose
 * id is the *refund's* id — recording a phantom payment.
 */
export function isRefundNotification(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const value = (body as Record<string, unknown>).payment_id;
  return typeof value === 'string' && value.length > 0;
}

/**
 * Validates a refund notification body whose signature has already been
 * verified. Signature first, then shape — parsing an unverified body means
 * running our own validation over an attacker's input.
 */
export function parseRefundNotification(body: unknown): DlocalRefund {
  return dlocalRefundSchema.parse(body);
}
