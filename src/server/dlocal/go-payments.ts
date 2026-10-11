/**
 * Typed dLocal **Go** payment operations — server only.
 *
 * The Go analogue of `payments.ts`, and the boundary where Go's vocabulary
 * stops. Above it the application deals in kobo, order numbers and our own
 * payment states; below it, in decimal amounts, `DP-…` ids and Go status
 * strings.
 *
 * Every field, endpoint and status below is recorded in
 * `docs/DLOCAL-GO-VERIFIED.md`, which holds the supplied Go documentation
 * alongside the sandbox responses observed on 2026-10-11. The repository rule
 * is unchanged from payins: a field that is not in that file does not get
 * written here. In particular Go returns **no** `status_code`, **no**
 * `payment_method_flow`, **no** `approved_date` and **no** bank-transfer
 * instructions, so none of those is read, stored or invented.
 *
 * Three rules are encoded here rather than left to call sites:
 *
 *  1. **Only the literal status `PAID` means paid.** Anything unrecognised is
 *     "not paid and not final", never optimistically interpreted, so a status
 *     Go adds after this was written cannot release goods.
 *
 *  2. **`redirect_url` is validated before anybody is sent to it.** It arrives
 *     over an authenticated TLS connection, which makes it trustworthy enough
 *     to store and nowhere near trustworthy enough to turn into a redirect
 *     without checking the host.
 *
 *  3. **The amount we send is the order's, in major units.** `amount` is in
 *     the currency named by `currency`, not in minor units, so the conversion
 *     happens exactly once — here — and is asserted in tests.
 */

import { z } from 'zod';

import { koboToProviderAmount } from '@/lib/money';

import { dlocalGoCall } from './go-client';
import { optionalRecord, optionalText, providerDate } from './fields';
import { amountKoboOrNull, type ProviderPayment } from './provider-payment';

/* ------------------------------------------------------------- statuses -- */

/**
 * Go payment statuses.
 *
 * `PENDING` and `PAID` are from the supplied documentation (§2: "status,
 * initially `PENDING`"), and `PENDING` with `status_detail: "CREATED"` is what
 * the sandbox returned for a freshly created payment. `REJECTED`, `CANCELLED`
 * and `EXPIRED` are mapped as terminal failures: each is a conservative
 * mapping, in the sense that misreading one of them can only ever deny a sale
 * we were told was dead, never pay for one that was not.
 *
 * The asymmetry is the point. A status wrongly treated as a failure costs a
 * retry; a status wrongly treated as a payment gives away stock. So the paid
 * side of this table contains exactly one documented value and nothing else.
 */
export const GO_STATUS = {
  PENDING: 'PENDING',
  PAID: 'PAID',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
} as const;

export type GoStatus = (typeof GO_STATUS)[keyof typeof GO_STATUS];

/** The one status that means money has actually moved. */
export function isGoPaidStatus(status: string): boolean {
  return status === GO_STATUS.PAID;
}

/** Terminal failure: no later notification turns this into a payment. */
export function isGoFailedStatus(status: string): boolean {
  return (
    status === GO_STATUS.REJECTED ||
    status === GO_STATUS.CANCELLED ||
    status === GO_STATUS.EXPIRED
  );
}

/** Still in flight — worth waiting on, worth polling. */
export function isGoPendingStatus(status: string): boolean {
  return status === GO_STATUS.PENDING;
}

/**
 * Classify a Go status.
 *
 * `unknown` is deliberately its own outcome rather than being folded into
 * `pending`: both must leave the order unpaid, but an unknown status means the
 * provider has said something this code was not written to understand, which
 * is worth an event row an operator can find.
 */
export function classifyGoStatus(status: string): ProviderPayment['outcome'] {
  if (isGoPaidStatus(status)) return 'paid';
  if (isGoFailedStatus(status)) return 'failed';
  if (isGoPendingStatus(status)) return 'pending';
  return 'unknown';
}

/* -------------------------------------------------------------- schemas -- */

/**
 * A Go payment object.
 *
 * `passthrough()` because Go may add fields and dropping an unknown one from an
 * audit payload loses evidence — the sandbox already returns `balance_currency`
 * and `taxes`, which this application does not act on but does keep.
 *
 * Required: `id`, `amount`, `currency`, `status`, `order_id`. Each one is
 * load-bearing for a decision. `order_id` is required even though the payins
 * schema treats it as optional, because for Go it is the *only* link back to
 * our own reservation: a Go notification carries a payment id and nothing else,
 * so the payment object's `order_id` is what proves which order it belongs to.
 */
export const goPaymentSchema = z
  .object({
    id: z.string().min(1),
    /** Major units in `currency`, e.g. `20000` or `168000.5`. Never kobo. */
    amount: z.number(),
    currency: z.string().min(1),
    country: optionalText,
    status: z.string().min(1),
    status_detail: optionalText,
    /** The key we sent. Our handle on this payment. */
    order_id: z.string().min(1),
    description: optionalText,
    notification_url: optionalText,
    success_url: optionalText,
    back_url: optionalText,
    /** Where the customer pays. Validated by `isGoCheckoutUrl` before use. */
    redirect_url: optionalText,
    created_date: providerDate,
    merchant_checkout_token: optionalText,
    /** False for the hosted-checkout flow this integration uses. */
    direct: z.boolean().nullish().transform((value) => value ?? undefined),
    payer: optionalRecord,
  })
  .passthrough();

export type GoPayment = z.infer<typeof goPaymentSchema>;

/**
 * A Go notification body.
 *
 * The supplied documentation gives exactly one field: `{"payment_id":"DP-283"}`.
 * The status is deliberately *not* read from here even if a future payload
 * carries one — the authenticated `GET /v1/payments/{id}` is authoritative, and
 * a notification is treated as a prompt to go and ask rather than as news.
 */
export const goNotificationSchema = z
  .object({ payment_id: z.string().min(1).max(200) })
  .passthrough();

export type GoNotification = z.infer<typeof goNotificationSchema>;

/**
 * Whether a Go notification body mentions a refund.
 *
 * No Go refund notification format appears in any documentation we hold, and
 * this integration does not support Go refunds (see `server/refunds.ts`). So a
 * body carrying any refund-shaped key is refused outright rather than being
 * read as the payment notification it is not — the same ordering rule that
 * keeps a payins refund from being parsed as a payment, applied to a provider
 * whose refund payload we cannot describe.
 */
export function mentionsGoRefund(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  return Object.keys(body as Record<string, unknown>).some((key) => /refund/i.test(key));
}

/* -------------------------------------------------- redirect validation -- */

/**
 * Hosts a Go checkout URL may live on, before any operator additions.
 *
 * `dlocalgo.com` and its subdomains. That is the registrable domain of both
 * documented API hosts (`api.dlocalgo.com`, `api-sbx.dlocalgo.com`) and of the
 * sandbox checkout URL this integration was verified against
 * (`https://checkout-sbx.dlocalgo.com/validate/<token>`, observed 2026-10-11).
 *
 * The check is at the registrable-domain level rather than pinned to
 * `checkout-sbx.dlocalgo.com` on purpose: the supplied documentation does not
 * name the checkout host, so pinning the one subdomain we have seen would
 * refuse a legitimate redirect the day dLocal moves it — and refusing a
 * redirect strands a customer who has a real payment waiting. An operator who
 * needs a host outside that domain can add it explicitly with
 * `DLOCAL_GO_CHECKOUT_HOSTS` after confirming it in the Go dashboard.
 */
const GO_CHECKOUT_DOMAIN = 'dlocalgo.com';

/**
 * Whether a provider-returned URL is somewhere we may send a customer.
 *
 * Pure, so the rule can be tested exhaustively. Requires:
 *  - a parseable absolute URL,
 *  - `https:` — a checkout page reached over plain HTTP is not one to use,
 *  - no embedded credentials (`https://evil@host/`, which browsers show
 *    confusingly and some parsers read differently from each other),
 *  - a host that is `dlocalgo.com`, a subdomain of it, or an operator-listed
 *    host.
 *
 * Note what this function is *not* for: it never builds a URL, and nothing
 * user-controlled reaches it. The only input is a provider response field.
 */
export function isGoCheckoutUrl(
  value: string | null | undefined,
  allowedHosts: readonly string[] = [],
): boolean {
  if (!value) return false;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (url.protocol !== 'https:') return false;
  if (url.username !== '' || url.password !== '') return false;

  const host = url.hostname.toLowerCase();
  if (host === GO_CHECKOUT_DOMAIN || host.endsWith(`.${GO_CHECKOUT_DOMAIN}`)) return true;

  return allowedHosts.some((allowed) => host === allowed.trim().toLowerCase());
}

/* -------------------------------------------------------------- requests -- */

export interface GoPayer {
  name: string;
  email: string;
  phone?: string;
  /** Nigeria: the payer's NIN. Sent to the provider, never persisted by us. */
  document?: string;
  /** `NIN` for Nigeria. Only ever sent alongside a document. */
  document_type?: string;
  /** Our own customer-side reference, for the provider's dashboard. */
  user_reference?: string;
}

export interface CreateGoPaymentInput {
  /** The key we choose for this attempt: the order number, suffixed on retry. */
  providerOrderId: string;
  amountKobo: number;
  payer: GoPayer;
  /** Absolute URL Go notifies on every status change. */
  notificationUrl: string;
  /** Where Go returns the customer on success. Never proof of payment. */
  successUrl: string;
  /** Where Go returns the customer if they back out. */
  backUrl: string;
  description?: string;
}

interface GoPaymentRequestBody {
  amount: number;
  currency: string;
  country: string;
  order_id: string;
  payer: GoPayer;
  notification_url: string;
  success_url: string;
  back_url: string;
  description?: string;
}

/** `order_id` is documented with a 128-character limit. Ours are ~17. */
export const GO_ORDER_ID_MAX_LENGTH = 128;

/** Go's `description` is a plain label; 100 characters is ample for ours. */
const GO_DESCRIPTION_MAX_LENGTH = 100;

export class DlocalGoRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DlocalGoRequestError';
  }
}

/**
 * Builds the creation request body.
 *
 * Exported so the field set and the units can be proven without credentials or
 * network. Three things it refuses to do:
 *
 *  - send a non-positive or non-integral kobo amount. `koboToProviderAmount`
 *    asserts the input is real money; a zero or negative amount would be a bug
 *    in our own pricing, and sending it would produce a provider error that
 *    reads like a configuration problem.
 *  - send an over-long `order_id`. The documented limit is 128 characters and
 *    silently truncating would break the only link back to our reservation.
 *  - send `document_type` without a `document`, or vice versa. One without the
 *    other is not a documented combination.
 *
 * Unlike payins, `description` is sent in both environments: the sandbox
 * directive behaviour that makes `description` dangerous for payins is a payins
 * sandbox feature, and nothing in the Go documentation or in the sandbox
 * responses observed on 2026-10-11 gives Go's `description` any meaning beyond
 * a label.
 */
export function buildGoPaymentBody(
  input: CreateGoPaymentInput,
  context: { country: string; currency: string },
): GoPaymentRequestBody {
  if (!input.providerOrderId || input.providerOrderId.length > GO_ORDER_ID_MAX_LENGTH) {
    throw new DlocalGoRequestError(
      `order_id must be 1-${GO_ORDER_ID_MAX_LENGTH} characters, received ${input.providerOrderId.length}`,
    );
  }

  // Throws MoneyError on anything that is not a usable kobo amount.
  const amount = koboToProviderAmount(input.amountKobo);
  if (amount <= 0) {
    throw new DlocalGoRequestError('A payment amount must be greater than zero.');
  }

  const payer: GoPayer = {
    name: input.payer.name,
    email: input.payer.email,
    ...(input.payer.phone ? { phone: input.payer.phone } : {}),
    ...(input.payer.document && input.payer.document_type
      ? { document: input.payer.document, document_type: input.payer.document_type }
      : {}),
    ...(input.payer.user_reference ? { user_reference: input.payer.user_reference } : {}),
  };

  return {
    amount,
    currency: context.currency,
    country: context.country,
    order_id: input.providerOrderId,
    payer,
    notification_url: input.notificationUrl,
    success_url: input.successUrl,
    back_url: input.backUrl,
    ...(input.description
      ? { description: input.description.slice(0, GO_DESCRIPTION_MAX_LENGTH) }
      : {}),
  };
}

/* ------------------------------------------------------------ operations -- */

/**
 * Creates a payment.
 *
 * Never retried on a transport failure — see `dlocalGoCall`. Go documents no
 * lookup by merchant `order_id`, so there is no equivalent of
 * `findPaymentByOrderId` to recover a lost response with, and the caller must
 * leave the attempt for reconciliation instead of sending it again.
 */
export async function createGoPayment(
  input: CreateGoPaymentInput,
  context: { country: string; currency: string },
): Promise<GoPayment> {
  const { data } = await dlocalGoCall<unknown>({
    method: 'POST',
    path: '/v1/payments',
    body: buildGoPaymentBody(input, context),
    retryable: false,
  });
  return goPaymentSchema.parse(data);
}

/**
 * The authoritative state of a payment.
 *
 * Idempotent, so it is retried on a transport failure, and it is what makes a
 * Go notification safe: the notification says only which payment to look at,
 * and this call says what is true about it.
 */
export async function getGoPayment(paymentId: string): Promise<GoPayment> {
  if (!paymentId || paymentId.length > 200) {
    throw new DlocalGoRequestError('Invalid provider payment id.');
  }

  const { data } = await dlocalGoCall<unknown>({
    method: 'GET',
    path: `/v1/payments/${encodeURIComponent(paymentId)}`,
    retryable: true,
  });
  return goPaymentSchema.parse(data);
}

/* ---------------------------------------------------------- adaptation -- */

/**
 * Adapt a Go payment object into the internal shape.
 *
 * `statusCode`, `paymentMethodFlow` and `bankTransfer` are null because Go
 * returns none of them. The dedupe key uses `status_detail` where payins uses
 * `status_code`, because that is the field Go actually varies — a payment goes
 * from `PENDING`/`CREATED` to its next state, and a key built from the status
 * alone would collapse two genuinely different events into one.
 */
export function normaliseGoPayment(payment: GoPayment): ProviderPayment {
  return {
    provider: 'dlocal_go',
    providerPaymentId: payment.id,
    merchantOrderId: payment.order_id,
    amountKobo: amountKoboOrNull(payment.amount),
    providerAmount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    statusDetail: payment.status_detail ?? null,
    statusCode: null,
    outcome: classifyGoStatus(payment.status),
    redirectUrl: payment.redirect_url ?? null,
    paymentMethodId: null,
    paymentMethodFlow: null,
    bankTransfer: null,
    payload: payment,
    eventKey: `${payment.id}:${payment.status}:${payment.status_detail ?? '-'}`,
  };
}
