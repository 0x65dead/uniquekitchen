/**
 * Paystack transactions: initialize and verify.
 *
 * The flow is Paystack's standard (redirect) checkout. We never see, collect
 * or store card data: `initializeTransaction` returns an `authorization_url`
 * on `checkout.paystack.com`, the customer pays there, and Paystack sends
 * them back to our callback URL. Coming back proves nothing — the state of a
 * transaction is only ever read from `verifyTransaction`, an authenticated
 * server-to-server call we make ourselves, or from a signature-verified
 * webhook whose contents are then confirmed by that same verify call.
 *
 * Amounts are kobo everywhere. Paystack denominates in the currency's lowest
 * unit, so the figure we send is the figure on the order row, unconverted.
 */

import { z } from 'zod';

import { paystackCall } from './client';
import type { PaymentOutcome, ProviderPayment } from './provider-payment';

export {
  PaystackApiError,
  PaystackNotConfiguredError,
  PaystackTransportError,
  paystackAvailable,
} from './client';

/* ------------------------------------------------------------------ types -- */

/** The parts of a Paystack transaction object this application reads. */
const paystackTransactionSchema = z
  .object({
    /** Paystack's numeric transaction id. */
    id: z.number(),
    /** The reference we chose. Echoed on every read of this transaction. */
    reference: z.string().min(1),
    /** Kobo. An integer by Paystack's own contract. */
    amount: z.number(),
    currency: z.string().min(1),
    /** success | failed | abandoned | pending | ongoing | processing | queued | reversed … */
    status: z.string().min(1),
    gateway_response: z.string().nullable().optional(),
    channel: z.string().nullable().optional(),
    paid_at: z.string().nullable().optional(),
  })
  .passthrough();

export type PaystackTransaction = z.infer<typeof paystackTransactionSchema>;

const initializeResponseSchema = z
  .object({
    authorization_url: z.string().min(1),
    access_code: z.string().min(1),
    reference: z.string().min(1),
  })
  .passthrough();

export interface InitializeResult {
  /** Paystack's hosted checkout page. Validated by the caller before use. */
  authorizationUrl: string;
  accessCode: string;
  /** The reference Paystack recorded — must equal the one we sent. */
  reference: string;
}

/* ----------------------------------------------------------------- calls -- */

export interface InitializeInput {
  /** Our reference for this attempt — `payments.provider_order_id`. */
  reference: string;
  amountKobo: number;
  /** The customer's email. Paystack requires one to open a transaction. */
  email: string;
  /** Where Paystack sends the customer back to. Carries our return token. */
  callbackUrl: string;
  /** Order payments carry the order number; wallet top-ups omit it. */
  orderNumber?: string;
  /** Extra metadata merged over the defaults (a wallet top-up's purpose and owner). */
  metadata?: Record<string, unknown>;
}

/**
 * Open a transaction and get the hosted-page URL.
 *
 * `POST` and therefore never retried by the client layer: a lost answer is
 * recovered by verifying the reference, which we chose before the call.
 */
export async function initializeTransaction(input: InitializeInput): Promise<InitializeResult> {
  const result = await paystackCall<unknown>({
    method: 'POST',
    path: '/transaction/initialize',
    body: {
      reference: input.reference,
      amount: input.amountKobo,
      currency: 'NGN',
      email: input.email,
      callback_url: input.callbackUrl,
      metadata: {
        ...(input.orderNumber ? { order_number: input.orderNumber } : {}),
        ...(input.metadata ?? {}),
      },
    },
  });
  const parsed = initializeResponseSchema.parse(result.data);
  return {
    authorizationUrl: parsed.authorization_url,
    accessCode: parsed.access_code,
    reference: parsed.reference,
  };
}

/**
 * Read a transaction back, by our reference.
 *
 * This is the authoritative read: webhook bodies and browser returns are
 * prompts to call this, never evidence in themselves.
 */
export async function verifyTransaction(reference: string): Promise<PaystackTransaction> {
  const result = await paystackCall<unknown>({
    method: 'GET',
    path: `/transaction/verify/${encodeURIComponent(reference)}`,
  });
  return paystackTransactionSchema.parse(result.data);
}

/* --------------------------------------------------------------- adapting -- */

/** Reduce a Paystack status string to the outcome vocabulary we act on. */
export function classifyPaystackStatus(status: string): PaymentOutcome {
  switch (status) {
    case 'success':
      return 'paid';
    case 'failed':
    case 'abandoned':
    case 'reversed':
      return 'failed';
    case 'pending':
    case 'ongoing':
    case 'processing':
    case 'queued':
      return 'pending';
    default:
      return 'unknown';
  }
}

/** A Paystack amount is usable only as a non-negative integer number of kobo. */
function amountKoboOrNull(amount: unknown): number | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  if (!Number.isInteger(amount) || amount < 0) return null;
  return amount;
}

/** Adapt a Paystack transaction object into the internal shape. */
export function normalisePaystackPayment(transaction: PaystackTransaction): ProviderPayment {
  return {
    provider: 'paystack',
    providerPaymentId: String(transaction.id),
    merchantOrderId: transaction.reference ?? null,
    amountKobo: amountKoboOrNull(transaction.amount),
    providerAmount: transaction.amount,
    currency: transaction.currency ?? null,
    status: transaction.status,
    statusDetail: transaction.gateway_response ?? null,
    statusCode: null,
    outcome: classifyPaystackStatus(transaction.status),
    redirectUrl: null,
    paymentMethodId: transaction.channel ?? null,
    paymentMethodFlow: null,
    bankTransfer: null,
    payload: transaction,
    eventKey: `${transaction.id}:${transaction.status}`,
  };
}

/**
 * Strip the fields of a provider payload that must never be persisted.
 *
 * Transaction objects come back from verify carrying an `authorization`
 * object (card brand, last four, bank — and an authorization code and
 * signature that are credentials for future charges, which this shop never
 * makes). The evidence we keep is the shape of the payment, not the means
 * to repeat it, so the code and signature are deleted and any raw card
 * object is dropped whole.
 */
export function sanitiseProviderPayload(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') return {};

  const clone: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
  delete clone.card;

  const authorization = clone.authorization;
  if (authorization && typeof authorization === 'object') {
    const scrubbed: Record<string, unknown> = { ...(authorization as Record<string, unknown>) };
    delete scrubbed.authorization_code;
    delete scrubbed.signature;
    clone.authorization = scrubbed;
  }

  return clone;
}
