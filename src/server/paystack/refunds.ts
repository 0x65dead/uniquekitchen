/**
 * Paystack refunds: create, read, and adapt into the snapshot shape
 * `server/refunds.ts` settles from.
 *
 * Paystack's refund API keys on the original transaction: `POST /refund`
 * takes the transaction id (or reference) and an amount in kobo, and returns
 * a refund object whose own numeric `id` is the handle for every later read.
 * Unlike the previous provider there is no merchant-chosen refund key, so a
 * creation whose response is lost is recovered by *listing the transaction's
 * refunds* and matching on amount — see `findRefundForTransaction`.
 *
 * Statuses are Paystack's: a refund is `pending` or `processing` until it is
 * `success` or `failed`. `needs-attention` means a human at Paystack or the
 * bank must act; it is not a failure and must not close the refund.
 */

import { z } from 'zod';

import { paystackCall } from './client';

/* ------------------------------------------------------------- statuses -- */

/** Our refund lifecycle values — the `refunds.status` column's vocabulary. */
export const REFUND_STATUS = {
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
} as const;

export type RefundStatus = (typeof REFUND_STATUS)[keyof typeof REFUND_STATUS];

/** The outcomes a provider refund status can mean to us. */
export type RefundStatusClass = 'pending' | 'succeeded' | 'failed' | 'unknown';

/** Reduce a Paystack refund status to its class. Status string only. */
export function classifyRefundStatus(status: string): RefundStatusClass {
  switch (status) {
    case 'success':
      return 'succeeded';
    case 'failed':
      return 'failed';
    case 'pending':
    case 'processing':
    case 'queued':
    case 'needs-attention':
      return 'pending';
    default:
      return 'unknown';
  }
}

/* -------------------------------------------------------------- schemas -- */

/**
 * A Paystack refund object: the `POST /refund` response, the
 * `GET /refund/{id}` response, an entry of `GET /refund`, and the `data` of a
 * `refund.*` webhook event. Only `id` and `status` are required — both are
 * load-bearing (correlation and decision) — and `amount` is deliberately not:
 * our own `refunds.amount_kobo` is the amount we act on, and a statement
 * without one is still worth recording.
 *
 * `transaction` arrives as a bare id on some endpoints and as an object
 * carrying the transaction `reference` on webhook events; both are accepted
 * and neither is guessed at.
 */
const paystackRefundSchema = z
  .object({
    id: z.number(),
    transaction: z
      .union([
        z.number(),
        z
          .object({ id: z.number().optional(), reference: z.string().optional() })
          .passthrough(),
      ])
      .optional(),
    /** Kobo, when present. */
    amount: z.number().optional(),
    currency: z.string().optional(),
    status: z.string().min(1),
    customer_note: z.string().nullable().optional(),
    merchant_note: z.string().nullable().optional(),
  })
  .passthrough();

export type PaystackRefund = z.infer<typeof paystackRefundSchema>;

/** Parse an unknown body (a webhook event's `data`) as a refund object. */
export function parsePaystackRefund(body: unknown): PaystackRefund {
  return paystackRefundSchema.parse(body);
}

/* -------------------------------------------------------------- snapshot -- */

/**
 * One shape for every refund read, with amounts already in kobo.
 *
 * `orderRefundId` is our own key from the `refunds` row. Paystack never
 * echoes it (its API takes no merchant refund key), so it is always
 * undefined here and correlation is by `providerRefundId` — the id the
 * create response returned and we stored before anything could be lost.
 */
export interface RefundSnapshot {
  providerRefundId: string | undefined;
  orderRefundId: string | undefined;
  status: string;
  statusCode: string | null;
  statusDetail: string | undefined;
  /** The amount Paystack reports for this refund, in kobo. Null when absent. */
  amountKobo: number | null;
  raw: Record<string, unknown>;
}

export function snapshotFromRefund(refund: PaystackRefund): RefundSnapshot {
  return {
    providerRefundId: String(refund.id),
    orderRefundId: undefined,
    status: refund.status,
    statusCode: null,
    statusDetail: undefined,
    amountKobo:
      typeof refund.amount === 'number' && Number.isInteger(refund.amount) ? refund.amount : null,
    raw: refund as Record<string, unknown>,
  };
}

/* -------------------------------------------------------------- requests -- */

export interface CreateRefundInput {
  /** Paystack's transaction id for the payment being refunded. */
  transactionId: string;
  amountKobo: number;
  /** The order desk's reason. Sent as the merchant note; never shown to the customer by us. */
  reason: string;
}

/**
 * Ask Paystack for a refund.
 *
 * `POST` and therefore never retried by the client layer: a lost answer is
 * recovered by listing the transaction's refunds, not by asking twice.
 */
export async function createRefund(input: CreateRefundInput): Promise<PaystackRefund> {
  const result = await paystackCall<unknown>({
    method: 'POST',
    path: '/refund',
    body: {
      transaction: input.transactionId,
      amount: input.amountKobo,
      merchant_note: input.reason.slice(0, 200),
    },
  });
  return paystackRefundSchema.parse(result.data);
}

/** Read one refund back by Paystack's refund id. */
export async function getRefund(refundId: string): Promise<PaystackRefund> {
  const result = await paystackCall<unknown>({
    method: 'GET',
    path: `/refund/${encodeURIComponent(refundId)}`,
  });
  return paystackRefundSchema.parse(result.data);
}

/**
 * The recovery lookup for a creation whose response was lost.
 *
 * Paystack lists a transaction's refunds; ours is the one whose amount
 * matches what we recorded before the call. A match on amount alone could
 * pick a *different* refund of the same size raised in the dashboard, so the
 * caller treats a found refund as evidence to record — the settle-once latch
 * in `server/refunds.ts` is what keeps a wrong pick from moving money twice.
 */
export async function findRefundForTransaction(
  transactionId: string,
  amountKobo: number,
): Promise<PaystackRefund | null> {
  const result = await paystackCall<unknown>({
    method: 'GET',
    path: `/refund?transaction=${encodeURIComponent(transactionId)}&perPage=50`,
  });
  const list = z.array(paystackRefundSchema).safeParse(result.data);
  if (!list.success) return null;
  const match = list.data
    .filter((refund) => refund.amount === amountKobo)
    .sort((a, b) => b.id - a.id)[0];
  return match ?? null;
}
