/**
 * Typed dLocal payin operations — server only.
 *
 * This is the boundary where dLocal's vocabulary stops. Above it the
 * application deals in kobo, order numbers and our own payment states; below
 * it, in decimal amounts, provider ids and dLocal status strings. Every
 * response is validated before it is believed, because the things we do with
 * these values — marking an order paid, sending a receipt — are not reversible
 * by a later correction.
 *
 * Three rules encoded here rather than left to call sites:
 *
 *  1. **Only the literal status `PAID` means paid.** `AUTHORIZED` is a hold and
 *     `VERIFIED` is a card check; neither has moved money. An unrecognised
 *     status is treated as "not paid and not final", never optimistically, so a
 *     status dLocal adds after this was written cannot silently release goods.
 *
 *  2. **`description` is not free text in sandbox.** dLocal's sandbox reads it
 *     as a directive telling the gateway which status to simulate. Sending a
 *     human-readable description there would make test payments settle
 *     arbitrarily, so it is only ever sent in production.
 *
 *  3. **Provider payloads are sanitised before they are stored or logged.** A
 *     dLocal payment object can carry a `card` object and the payer's national
 *     identity number. Neither belongs in our database, and `payment_events`
 *     documents itself as never containing card data.
 */

import { z } from 'zod';

import { koboToProviderAmount } from '@/lib/money';

import { dlocalCall, DlocalApiError } from './client';

/* ------------------------------------------------------------- statuses -- */

/**
 * Payment statuses, verified from dLocal's status-code page.
 *
 * Parsed as a plain string rather than an enum: an unknown status must not
 * throw inside a webhook — that would make dLocal retry a notification we can
 * never accept, for four days. It is classified conservatively instead.
 */
export const DLOCAL_STATUS = {
  PENDING: 'PENDING',
  PAID: 'PAID',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  AUTHORIZED: 'AUTHORIZED',
  VERIFIED: 'VERIFIED',
} as const;

export type DlocalStatus = (typeof DLOCAL_STATUS)[keyof typeof DLOCAL_STATUS];

/** The one status that means money has actually moved. */
export function isPaidStatus(status: string): boolean {
  return status === DLOCAL_STATUS.PAID;
}

/** Terminal failure: no further notification will change this into a payment. */
export function isFailedStatus(status: string): boolean {
  return status === DLOCAL_STATUS.REJECTED || status === DLOCAL_STATUS.CANCELLED;
}

/**
 * Still in flight — worth waiting on, worth polling.
 *
 * `AUTHORIZED` and `VERIFIED` sit here rather than with the successes on
 * purpose: both are real, non-final provider states where no capture has
 * happened. Treating them as pending means the customer keeps seeing "payment
 * processing" instead of a confirmation for money we have not received.
 */
export function isPendingStatus(status: string): boolean {
  return (
    status === DLOCAL_STATUS.PENDING ||
    status === DLOCAL_STATUS.AUTHORIZED ||
    status === DLOCAL_STATUS.VERIFIED
  );
}

/**
 * The four outcomes anything reading a dLocal status must account for.
 *
 * Returned as a closed union so that a `switch` over it fails to typecheck when
 * a case is missed. `unknown` is deliberately its own outcome rather than being
 * folded into `pending`: the two call for different handling. A pending payment
 * is waiting for the customer; an unknown status means dLocal has told us
 * something this code was not written to understand, which is worth recording
 * and alerting on even though — like pending — it must never release goods.
 */
export type DlocalStatusClass = 'paid' | 'failed' | 'pending' | 'unknown';

export function classifyDlocalStatus(status: string): DlocalStatusClass {
  if (isPaidStatus(status)) return 'paid';
  if (isFailedStatus(status)) return 'failed';
  if (isPendingStatus(status)) return 'pending';
  return 'unknown';
}

/* -------------------------------------------------------------- schemas -- */

/**
 * `status_code` comes back as a string in payment responses (`"200"`) and as a
 * number in refund responses (`200`). Normalised to a string so one column can
 * hold both without the caller having to know which endpoint it came from.
 */
const statusCode = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => (value === undefined || value === null ? null : String(value)));

/**
 * An optional string that tolerates an explicit `null`.
 *
 * dLocal omits most absent fields, but not all of them — a REDIRECT payment
 * that has already been paid comes back with `redirect_url: null` rather than
 * with the key missing. A schema that accepted only `undefined` would throw on
 * a perfectly ordinary notification, and a webhook that throws is a payment
 * that never gets recorded.
 */
const optionalText = z
  .string()
  .nullish()
  .transform((value) => value ?? undefined);

/** The same tolerance for the object-shaped optional fields. */
const optionalRecord = z
  .record(z.unknown())
  .nullish()
  .transform((value) => value ?? undefined);

/**
 * Timestamps are returned in at least three different shapes across dLocal's
 * own examples — `2018-02-15T15:14:52-00:00`, `2018-12-26T20:37:20.000+0000`,
 * and one that is simply malformed. They are kept as received and never parsed
 * into a `Date` here; our own `created_at` is the timestamp we order by.
 */
const providerDate = z
  .string()
  .nullish()
  .transform((value) => value ?? undefined);

/**
 * A dLocal payment object.
 *
 * `passthrough()` because dLocal may add fields, and dropping an unknown one
 * from an audit payload loses evidence. Only the fields the application acts on
 * are required: an `id` and a `status` with nothing in them would leave us
 * unable to reconcile or to decide anything.
 */
export const dlocalPaymentSchema = z
  .object({
    id: z.string().min(1),
    /** Major units with decimals, e.g. `168000.00`. Never kobo. */
    amount: z.number(),
    currency: z.string().min(1),
    country: optionalText,
    payment_method_id: optionalText,
    payment_method_type: optionalText,
    payment_method_flow: optionalText,
    created_date: providerDate,
    approved_date: providerDate,
    status: z.string().min(1),
    status_detail: optionalText,
    status_code: statusCode,
    /** What we sent — our own order key for this attempt. */
    order_id: optionalText,
    notification_url: optionalText,
    /** Present on REDIRECT flows. Where the customer is sent to pay. */
    redirect_url: optionalText,
    /**
     * Present on DIRECT bank-transfer flows: the account the customer pays
     * into, issued by dLocal per transaction. Shape varies by country, so it is
     * stored as received rather than modelled — and never hard-coded.
     */
    bank_transfer: optionalRecord,
    /** Present on DIRECT cash/ticket flows. */
    ticket: optionalRecord,
  })
  .passthrough();

export type DlocalPayment = z.infer<typeof dlocalPaymentSchema>;

export const dlocalPaymentStatusSchema = z
  .object({
    id: z.string().min(1),
    status: z.string().min(1),
    status_detail: z.string().optional(),
    status_code: statusCode,
  })
  .passthrough();

export type DlocalPaymentStatus = z.infer<typeof dlocalPaymentStatusSchema>;

/** The 200 body of `GET /orders/{order_id}` — one payment, keyed by our id. */
export const dlocalOrderSchema = z
  .object({
    payment_id: z.string().min(1),
    order_id: z.string().optional(),
    amount: z.number().optional(),
    currency: z.string().optional(),
    status: z.string().min(1),
    status_code: statusCode,
    status_detail: z.string().optional(),
    created_date: providerDate,
    approved_date: providerDate,
  })
  .passthrough();

export type DlocalOrder = z.infer<typeof dlocalOrderSchema>;

export const dlocalRefundSchema = z
  .object({
    id: z.string().min(1),
    payment_id: z.string().optional(),
    amount: z.number(),
    currency: z.string().optional(),
    status: z.string().min(1),
    status_code: statusCode,
    status_detail: z.string().optional(),
    amount_refunded: z.number().optional(),
    created_date: providerDate,
  })
  .passthrough();

export type DlocalRefund = z.infer<typeof dlocalRefundSchema>;

/* ---------------------------------------------------------- sanitisation -- */

/**
 * Strips everything that must never reach our database or our logs.
 *
 * Removed:
 *  - `card` — holder name, expiry, brand and last four. The brief forbids
 *    storing card details, and last four plus expiry is more than a receipt
 *    needs. Nothing in this application renders it, so nothing keeps it.
 *  - `payer.document` — the payer's NIN. A national identity number is not ours
 *    to retain once the payment is made; it was collected to satisfy dLocal's
 *    requirement for the charge, not to build a record.
 *
 * Applied before a payload is written to `payment_events`, whose own column
 * comment promises it "never contains card data". This function is what makes
 * that promise true rather than aspirational.
 */
export function sanitiseProviderPayload(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') return {};

  const clone: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
  delete clone.card;

  const payer = clone.payer;
  if (payer && typeof payer === 'object') {
    const scrubbed: Record<string, unknown> = { ...(payer as Record<string, unknown>) };
    delete scrubbed.document;
    delete scrubbed.document_type;
    clone.payer = scrubbed;
  }

  return clone;
}

/* -------------------------------------------------------------- requests -- */

export interface DlocalPayerAddress {
  state?: string;
  city?: string;
  zip_code?: string;
  street?: string;
  number?: string;
}

export interface DlocalPayer {
  name: string;
  email: string;
  /** Nigeria: NIN, exactly 11 digits. Required by dLocal for NG payins. */
  document: string;
  phone?: string;
  /** Our own customer identifier, for the provider's risk scoring. */
  user_reference?: string;
  address?: DlocalPayerAddress;
}

export interface CreatePaymentInput {
  /**
   * The key *we* choose for this attempt: the order number for a first attempt,
   * suffixed for a retry. dLocal treats it as a 1:1 handle on one payment, so a
   * value may never be sent twice.
   */
  providerOrderId: string;
  amountKobo: number;
  /** `CARD`, `OW`, `OP`, `GW`, `IO`, `NG`, or omitted to let dLocal choose. */
  paymentMethodId?: string;
  /** REDIRECT sends the customer to dLocal; DIRECT returns instructions. */
  flow?: 'REDIRECT' | 'DIRECT';
  payer: DlocalPayer;
  /** Absolute URL dLocal notifies on every status change. */
  notificationUrl: string;
  /** Absolute URL the customer returns to. Never treated as proof of payment. */
  callbackUrl: string;
  /**
   * Production-only human description.
   *
   * Ignored in sandbox, where dLocal reads this field as an instruction for
   * which status to simulate. See `sandboxStatusCode`.
   */
  description?: string;
  /**
   * Sandbox-only: the status code to make the sandbox return, e.g. `'200'` for
   * paid or `'300'` for rejected. Sent in `description`, which is what dLocal's
   * documented sandbox mechanism actually uses. Has no effect in production and
   * is refused there.
   */
  sandboxStatusCode?: string;
}

interface DlocalPaymentRequestBody {
  amount: number;
  currency: string;
  country: string;
  order_id: string;
  payment_method_flow: string;
  payer: DlocalPayer;
  notification_url: string;
  callback_url: string;
  payment_method_id?: string;
  description?: string;
}

/**
 * Builds the request body.
 *
 * Exported so it can be tested without network or credentials — the sandbox
 * `description` rule in particular is the kind of thing that must be proven,
 * not asserted.
 */
export function buildCreatePaymentBody(
  input: CreatePaymentInput,
  context: { country: string; currency: string; environment: 'sandbox' | 'production' },
): DlocalPaymentRequestBody {
  const body: DlocalPaymentRequestBody = {
    amount: koboToProviderAmount(input.amountKobo),
    currency: context.currency,
    country: context.country,
    order_id: input.providerOrderId,
    payment_method_flow: input.flow ?? 'REDIRECT',
    payer: input.payer,
    notification_url: input.notificationUrl,
    callback_url: input.callbackUrl,
  };

  if (input.paymentMethodId) body.payment_method_id = input.paymentMethodId;

  if (context.environment === 'sandbox') {
    // In sandbox the field is a control, not a label. Only a deliberate status
    // directive goes in it; a human description here would make the gateway
    // settle on whatever that text happened to parse as.
    if (input.sandboxStatusCode) body.description = input.sandboxStatusCode;
  } else if (input.description) {
    body.description = input.description;
  }

  return body;
}

/* ------------------------------------------------------------ operations -- */

/**
 * Creates a payment.
 *
 * Never retried on a transport failure — see `dlocalCall`. If this throws
 * `DlocalTransportError`, the correct recovery is `findPaymentByOrderId` with
 * the same `providerOrderId`, which answers whether the payment was created
 * without risking a second charge.
 */
export async function createPayment(
  input: CreatePaymentInput,
  context: { country: string; currency: string; environment: 'sandbox' | 'production' },
): Promise<DlocalPayment> {
  const { data } = await dlocalCall<unknown>({
    method: 'POST',
    path: '/payments',
    body: buildCreatePaymentBody(input, context),
    retryable: false,
  });
  return dlocalPaymentSchema.parse(data);
}

/** The authoritative status of a payment. Cheap; safe to poll. */
export async function getPaymentStatus(paymentId: string): Promise<DlocalPaymentStatus> {
  const { data } = await dlocalCall<unknown>({
    method: 'GET',
    path: `/payments/${encodeURIComponent(paymentId)}/status`,
    retryable: true,
  });
  return dlocalPaymentStatusSchema.parse(data);
}

/** The full payment object, including any redirect or bank-transfer details. */
export async function getPayment(paymentId: string): Promise<DlocalPayment> {
  const { data } = await dlocalCall<unknown>({
    method: 'GET',
    path: `/payments/${encodeURIComponent(paymentId)}`,
    retryable: true,
  });
  return dlocalPaymentSchema.parse(data);
}

/**
 * Looks a payment up by the key we chose, returning `null` when there is none.
 *
 * The recovery path for a `POST /payments` whose response we never saw. A 404
 * here (dLocal code 4000, "Payment not found") is a definite answer that the
 * payment does not exist and the attempt may safely be re-sent — which is the
 * only way to distinguish that from a charge we simply failed to record.
 */
export async function findPaymentByOrderId(providerOrderId: string): Promise<DlocalOrder | null> {
  try {
    const { data } = await dlocalCall<unknown>({
      method: 'GET',
      path: `/orders/${encodeURIComponent(providerOrderId)}`,
      retryable: true,
    });
    return dlocalOrderSchema.parse(data);
  } catch (error) {
    if (error instanceof DlocalApiError && error.isNotFound) return null;
    throw error;
  }
}

/** Cancels a pending payment. Takes no request body, per the documentation. */
export async function cancelPayment(paymentId: string): Promise<DlocalPayment> {
  const { data } = await dlocalCall<unknown>({
    method: 'POST',
    path: `/payments/${encodeURIComponent(paymentId)}/cancel`,
    retryable: false,
  });
  return dlocalPaymentSchema.parse(data);
}

export interface CreateRefundInput {
  paymentId: string;
  amountKobo: number;
  currency: string;
  notificationUrl: string;
}

/**
 * Requests a refund.
 *
 * Not necessarily immediate: where dLocal lacks the buyer's bank details it
 * emails them to collect them, so a `SUCCESS` here is the request being
 * accepted, not the money having landed. Admin UI must not present it as done.
 */
export async function createRefund(input: CreateRefundInput): Promise<DlocalRefund> {
  const { data } = await dlocalCall<unknown>({
    method: 'POST',
    path: '/refunds',
    body: {
      payment_id: input.paymentId,
      amount: koboToProviderAmount(input.amountKobo),
      currency: input.currency,
      notification_url: input.notificationUrl,
    },
    retryable: false,
  });
  return dlocalRefundSchema.parse(data);
}

export async function getRefund(refundId: string): Promise<DlocalRefund> {
  const { data } = await dlocalCall<unknown>({
    method: 'GET',
    path: `/refunds/${encodeURIComponent(refundId)}`,
    retryable: true,
  });
  return dlocalRefundSchema.parse(data);
}

/**
 * Validates a notification body that has already had its signature verified.
 *
 * Signature first, then shape — in that order. Parsing an unverified body means
 * running our own validation over an attacker's input, and any decision taken
 * from it is a decision taken on their behalf.
 */
export function parseNotification(rawBody: string): DlocalPayment {
  return dlocalPaymentSchema.parse(JSON.parse(rawBody));
}
