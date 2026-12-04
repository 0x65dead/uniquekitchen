/**
 * The HTTP layer for Paystack — server only.
 *
 * Everything above this file works in typed request and response objects;
 * everything about headers, timeouts, retry safety and error shape lives here.
 * Nothing else in the application calls `fetch` against Paystack.
 *
 * Two decisions carry weight:
 *
 *  1. **Only idempotent requests are retried.** A network timeout on
 *     `POST /transaction/initialize` does not mean the transaction was not
 *     created; it means we do not know. The transaction carries *our*
 *     reference, chosen before the call, so the recovery path is a verify
 *     lookup by that reference rather than a re-send — re-sending is how a
 *     customer ends up with two payable transactions for one order. Refund
 *     creation is likewise never retried here; the refunds module reconciles
 *     by listing the transaction's refunds instead.
 *
 *  2. **Errors are typed and never carry secrets.** Callers branch on the
 *     error class and HTTP status rather than matching message text. Request
 *     bodies are never attached to an error or logged.
 */

import { paystackConfig } from '@/lib/config';

/**
 * How long a single attempt may take.
 *
 * Creating a transaction is on the customer's critical path — they are
 * watching a spinner — so it cannot hang indefinitely. Fifteen seconds is
 * generous for a JSON API and still short enough that a stalled provider
 * produces a clear failure rather than a browser timeout with no record.
 */
const DEFAULT_TIMEOUT_MS = 15_000;

/** Attempts for a retryable (idempotent GET) request: the first, then two more. */
const MAX_ATTEMPTS = 3;

/** Raised when a Paystack call is attempted without credentials configured. */
export class PaystackNotConfiguredError extends Error {
  constructor() {
    super('Paystack is not configured. Set PAYSTACK_SECRET_KEY. See docs/ENVIRONMENT.md.');
    this.name = 'PaystackNotConfiguredError';
  }
}

/**
 * Paystack answered, and said no.
 *
 * Carries the HTTP status because callers need it: a 404 on a verify lookup
 * is an expected answer ("no such transaction"), while a 400 is a bug in
 * our request.
 */
export class PaystackApiError extends Error {
  readonly status: number;
  /** True when the answer was a 404 — the resource does not exist there. */
  readonly isNotFound: boolean;

  constructor(options: { status: number; detail: string }) {
    super(options.detail);
    this.name = 'PaystackApiError';
    this.status = options.status;
    this.isNotFound = options.status === 404;
  }
}

/** Paystack did not answer at all. The request may or may not have landed. */
export class PaystackTransportError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'PaystackTransportError';
  }
}

export interface PaystackCallOptions {
  method: 'GET' | 'POST';
  /** Path under the API base, e.g. `/transaction/verify/UK-1`. */
  path: string;
  /** JSON body for POST. Serialised once, here. */
  body?: Record<string, unknown>;
  /** Only idempotent requests may be retried. Defaults to `method === 'GET'`. */
  retryable?: boolean;
}

export interface PaystackCallResult<T> {
  status: number;
  data: T;
}

/** True when credentials exist. Lets callers fail closed without throwing. */
export function paystackAvailable(): boolean {
  return paystackConfig().configured;
}

/**
 * One call against the Paystack API.
 *
 * Paystack wraps every response in `{ status: boolean, message, data }`;
 * this unwraps `data` and turns both HTTP failures and `status: false`
 * envelopes into a typed `PaystackApiError` carrying Paystack's own message.
 */
export async function paystackCall<T>(options: PaystackCallOptions): Promise<PaystackCallResult<T>> {
  const config = paystackConfig();
  if (!config.configured || config.secretKey === null) {
    throw new PaystackNotConfiguredError();
  }

  const retryable = options.retryable ?? options.method === 'GET';
  const attempts = retryable ? MAX_ATTEMPTS : 1;
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(`${config.baseUrl}${options.path}`, {
        method: options.method,
        headers: {
          Authorization: `Bearer ${config.secretKey}`,
          'Content-Type': 'application/json',
        },
        ...(body !== undefined ? { body } : {}),
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      });

      const text = await response.text();
      let envelope: { status?: unknown; message?: unknown; data?: unknown } = {};
      try {
        envelope = JSON.parse(text) as typeof envelope;
      } catch {
        // A non-JSON answer (a proxy error page, say) is an API error with
        // no message worth quoting; the status is the information.
        throw new PaystackApiError({
          status: response.status,
          detail: `Paystack answered HTTP ${response.status} with a body that was not JSON.`,
        });
      }

      if (!response.ok || envelope.status !== true) {
        throw new PaystackApiError({
          status: response.status,
          detail:
            typeof envelope.message === 'string' && envelope.message.length > 0
              ? envelope.message.slice(0, 500)
              : `Paystack answered HTTP ${response.status}.`,
        });
      }

      return { status: response.status, data: envelope.data as T };
    } catch (error) {
      if (error instanceof PaystackApiError) throw error;
      lastError = error;
      // Transport failure. Retry only when the caller said the request is
      // idempotent; otherwise the unknown outcome is the caller's to handle.
      if (attempt === attempts) break;
    }
  }

  throw new PaystackTransportError(
    `Paystack did not answer (${lastError instanceof Error ? lastError.name : 'unknown error'}).`,
  );
}
