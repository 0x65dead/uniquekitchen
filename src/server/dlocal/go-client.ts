/**
 * The HTTP layer for dLocal **Go** — server only.
 *
 * The sibling of `client.ts`, and deliberately a sibling rather than a branch
 * inside it. Go is a separate product: a separate host, a separate credential
 * pair, a single `Authorization: Bearer <key>:<secret>` header instead of five
 * signed ones, and its own error vocabulary. A shared signer with an `if` in it
 * would make it possible to send payins headers to Go, or to sign a Go request
 * with the payins secret, and both failures look like "invalid credentials"
 * from the outside.
 *
 * What this file carries over from `client.ts`, because the reasoning is the
 * same wherever a payment API is involved:
 *
 *  1. **Only idempotent requests are retried.** A timeout on
 *     `POST /v1/payments` does not mean no payment was created; it means we do
 *     not know. Re-sending is forbidden here and the caller is given a typed
 *     transport error to leave the attempt recoverable. (Go does refuse a
 *     repeated `order_id` with code 5009 — verified in sandbox, see
 *     `docs/DLOCAL-GO-VERIFIED.md` §4 — so a *deliberate* retry cannot double
 *     charge. That is a safety net for operators, not a licence to retry
 *     automatically.)
 *
 *  2. **Errors are typed and never carry a request body.** A create body holds
 *     the payer's name, email and NIN. Nothing in this module logs it or
 *     attaches it to an error. The provider's own `{code, message}` error body
 *     *is* surfaced, because it says things like "Amount to low." that an
 *     operator needs and that contain nothing about the customer.
 *
 *  3. **Transport failure and provider refusal are different types.** The
 *     expiry sweep and the payment-refresh path both have to tell "the
 *     provider says this payment failed" from "the provider did not answer",
 *     and a single error class makes that distinction a string comparison.
 */

import { dlocalGoConfig, type DlocalEnvironment } from '@/lib/config';

const DEFAULT_TIMEOUT_MS = 15_000;

/** Attempts for a retryable (read-only) request: the first, then two more. */
const MAX_ATTEMPTS = 3;

/* ------------------------------------------------------------- codes ----- */

/**
 * Error codes observed from the sandbox on 2026-10-11 and recorded in
 * `docs/DLOCAL-GO-VERIFIED.md` §6. Only codes with evidence are named here;
 * anything else is carried through as a number and classified as unknown.
 */
export const DLOCAL_GO_INVALID_CREDENTIAL = 3001;
export const DLOCAL_GO_PAYMENT_NOT_FOUND = 4000;
export const DLOCAL_GO_DUPLICATED_ORDER_ID = 5009;
export const DLOCAL_GO_AMOUNT_TOO_LOW = 5016;

/* ------------------------------------------------------------ errors ----- */

export class DlocalGoNotConfiguredError extends Error {
  constructor() {
    super(
      'dLocal Go is not configured. Set DLOCAL_GO_API_KEY and DLOCAL_GO_SECRET_KEY. See docs/DLOCAL-GO.md.',
    );
    this.name = 'DlocalGoNotConfiguredError';
  }
}

/** dLocal Go answered, and said no. */
export class DlocalGoApiError extends Error {
  readonly status: number;
  readonly code: number | null;

  constructor(options: { status: number; code: number | null; detail: string }) {
    super(options.detail);
    this.name = 'DlocalGoApiError';
    this.status = options.status;
    this.code = options.code;
  }

  get isNotFound(): boolean {
    return this.status === 404 || this.code === DLOCAL_GO_PAYMENT_NOT_FOUND;
  }

  get isAuthFailure(): boolean {
    return (
      this.status === 401 ||
      this.status === 403 ||
      this.code === DLOCAL_GO_INVALID_CREDENTIAL
    );
  }

  /**
   * The provider already holds a payment under the `order_id` we sent.
   *
   * Not a failure to be retried or hidden: it is positive evidence that a
   * payment exists for this attempt's key, which is exactly what the caller
   * needs to know after a creation whose response was lost.
   */
  get isDuplicateOrderId(): boolean {
    return this.code === DLOCAL_GO_DUPLICATED_ORDER_ID;
  }
}

/** dLocal Go did not answer. The outcome of the request is unknown. */
export class DlocalGoTransportError extends Error {
  readonly attempts: number;

  constructor(detail: string, attempts: number, cause?: unknown) {
    super(detail, { cause });
    this.name = 'DlocalGoTransportError';
    this.attempts = attempts;
  }
}

/* ------------------------------------------------------- credentials ----- */

interface ResolvedGoCredentials {
  baseUrl: string;
  apiKey: string;
  secretKey: string;
  environment: DlocalEnvironment;
}

function credentials(): ResolvedGoCredentials {
  const config = dlocalGoConfig();

  if (!config.configured || !config.apiKey || !config.secretKey) {
    throw new DlocalGoNotConfiguredError();
  }

  return {
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    secretKey: config.secretKey,
    environment: config.environment,
  };
}

/**
 * The documented Go authentication header: `Bearer <api key>:<secret key>`.
 *
 * Exported as a pure function so the exact construction can be asserted in a
 * test without credentials. The colon is not a separator we invented and the
 * two halves are not interchangeable — a swapped pair authenticates as nothing
 * and returns 403 with code 3001.
 */
export function dlocalGoAuthorizationHeader(apiKey: string, secretKey: string): string {
  return `Bearer ${apiKey}:${secretKey}`;
}

export function dlocalGoAvailable(): boolean {
  return dlocalGoConfig().configured;
}

/* ------------------------------------------------------------- calls ----- */

export interface DlocalGoCallOptions {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  /** Only ever true for a read. See rule 1 in the module header. */
  retryable?: boolean;
  timeoutMs?: number;
}

export interface DlocalGoCallResult<T> {
  data: T;
  status: number;
  environment: DlocalEnvironment;
}

interface GoErrorBody {
  code?: unknown;
  message?: unknown;
}

function apiError(status: number, rawBody: string): DlocalGoApiError {
  let parsed: GoErrorBody | null = null;

  if (rawBody.trim()) {
    try {
      const candidate: unknown = JSON.parse(rawBody);
      if (candidate && typeof candidate === 'object') parsed = candidate as GoErrorBody;
    } catch {
      parsed = null;
    }
  }

  const code = typeof parsed?.code === 'number' ? parsed.code : null;
  const message = typeof parsed?.message === 'string' ? parsed.message : null;

  const parts = [`dLocal Go responded ${status}`];
  if (code !== null) parts.push(`code ${code}`);
  if (message) parts.push(message);

  if (status === 401 || status === 403 || code === DLOCAL_GO_INVALID_CREDENTIAL) {
    parts.push(
      'The API key and secret key may be wrong for this environment — Go sandbox credentials do not authenticate against the production host.',
    );
  }

  return new DlocalGoApiError({ status, code, detail: parts.join(' ') });
}

function worthRetrying(status: number): boolean {
  return status === 429 || status >= 500;
}

function backoffMs(attempt: number): number {
  return attempt === 1 ? 250 : 1_000;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function dlocalGoCall<T>(
  options: DlocalGoCallOptions,
): Promise<DlocalGoCallResult<T>> {
  const { baseUrl, apiKey, secretKey, environment } = credentials();

  const body = options.body === undefined ? '' : JSON.stringify(options.body);
  const url = `${baseUrl}${options.path}`;
  const retryable = options.retryable ?? false;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const attempts = retryable ? MAX_ATTEMPTS : 1;

  let lastTransportFailure: unknown = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let response: Response;

    try {
      response = await fetch(url, {
        method: options.method,
        headers: {
          Authorization: dlocalGoAuthorizationHeader(apiKey, secretKey),
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: body === '' ? undefined : body,
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
        // A redirect from a payments API is not something to follow with a
        // credential attached.
        redirect: 'error',
      });
    } catch (cause) {
      lastTransportFailure = cause;

      if (retryable && attempt < attempts) {
        await sleep(backoffMs(attempt));
        continue;
      }

      const reason = cause instanceof Error ? cause.message : 'unknown transport failure';

      throw new DlocalGoTransportError(
        `dLocal Go ${options.method} ${options.path} did not complete after ${attempt} attempt(s): ${reason}`,
        attempt,
        cause,
      );
    }

    const text = await response.text();

    if (!response.ok) {
      if (retryable && attempt < attempts && worthRetrying(response.status)) {
        await sleep(backoffMs(attempt));
        continue;
      }
      throw apiError(response.status, text);
    }

    let data: unknown = null;

    if (text.trim()) {
      try {
        data = JSON.parse(text);
      } catch {
        throw new DlocalGoApiError({
          status: response.status,
          code: null,
          detail: `dLocal Go ${options.method} ${options.path} returned a non-JSON response.`,
        });
      }
    }

    return { data: data as T, status: response.status, environment };
  }

  const reason =
    lastTransportFailure instanceof Error ? lastTransportFailure.message : 'unknown';

  throw new DlocalGoTransportError(
    `dLocal Go ${options.method} ${options.path} did not complete after ${attempts} attempts: ${reason}`,
    attempts,
    lastTransportFailure,
  );
}
