/**
 * The signed HTTP layer for dLocal payins — server only.
 *
 * Everything above this file works in typed request and response objects;
 * everything about headers, signing, timeouts, retry safety and error shape
 * lives here. Nothing else in the application calls `fetch` against dLocal.
 *
 * Three decisions in here carry real weight:
 *
 *  1. **The body is serialised exactly once.** The signature covers bytes, not
 *     meaning, so the string that is signed is the string that is sent. Building
 *     the JSON twice — once to sign, once to transmit — would work until some
 *     future refactor changed key order between the two calls, and then fail as
 *     an opaque authentication error.
 *
 *  2. **Only idempotent requests are retried.** A network timeout on
 *     `POST /payments` does not mean the payment was not created; it means we do
 *     not know. Re-sending could charge a customer twice, so it is forbidden
 *     here. `GET /orders/{our order id}` is the documented way to find out what
 *     actually happened, and because we choose that key before making the call,
 *     it works even though we never received a payment id.
 *
 *  3. **Errors are typed and never carry secrets.** Callers branch on status and
 *     dLocal's numeric code rather than matching message text. Request bodies
 *     are never attached to an error or logged: a payin body contains the
 *     payer's name, email and NIN.
 */

import { dlocalConfig, type DlocalEnvironment } from '@/lib/config';

import { dlocalDate, dlocalHeaders } from './signature';

/**
 * How long a single attempt may take.
 *
 * Creating a payment is on the customer's critical path — they are watching a
 * spinner — so it cannot hang indefinitely. Fifteen seconds is generous for a
 * JSON API and still short enough that a stalled provider produces a clear
 * failure rather than a browser timeout with no record on our side.
 */
const DEFAULT_TIMEOUT_MS = 15_000;

/** Attempts for a retryable request: the first, then two more. */
const MAX_ATTEMPTS = 3;

/** dLocal's own code for "invalid credential", documented with its resolution tips. */
export const DLOCAL_INVALID_CREDENTIAL = 3001;

/** dLocal's code for a `GET /orders/{order_id}` that matched nothing. */
export const DLOCAL_PAYMENT_NOT_FOUND = 4000;

/** Raised when a dLocal call is attempted without credentials configured. */
export class DlocalNotConfiguredError extends Error {
  constructor() {
    super(
      'dLocal is not configured. Set DLOCAL_X_LOGIN, DLOCAL_TRANS_KEY and DLOCAL_SECRET_KEY. See docs/ENVIRONMENT.md.',
    );
    this.name = 'DlocalNotConfiguredError';
  }
}

/**
 * dLocal answered, and said no.
 *
 * Carries the HTTP status alongside dLocal's own `code` because the two mean
 * different things and callers need both: a 404 with code 4000 on an order
 * lookup is an expected answer ("no such payment"), while a 400 with code 5001
 * is a bug in our request.
 */
export class DlocalApiError extends Error {
  readonly status: number;
  readonly code: number | null;
  /** Which request field dLocal objected to, when it says. Never a value. */
  readonly param: string | null;

  constructor(options: { status: number; code: number | null; param?: string | null; detail: string }) {
    super(options.detail);
    this.name = 'DlocalApiError';
    this.status = options.status;
    this.code = options.code;
    this.param = options.param ?? null;
  }

  /** No payment exists for the identifier asked about. */
  get isNotFound(): boolean {
    return this.status === 404 || this.code === DLOCAL_PAYMENT_NOT_FOUND;
  }

  /** Credentials rejected — or, just as likely, this server's IP is not allow-listed. */
  get isAuthFailure(): boolean {
    return this.status === 401 || this.status === 403 || this.code === DLOCAL_INVALID_CREDENTIAL;
  }
}

/** The request never got an answer: DNS, TLS, connection reset, or timeout. */
export class DlocalTransportError extends Error {
  readonly attempts: number;

  constructor(detail: string, attempts: number, cause?: unknown) {
    super(detail, { cause });
    this.name = 'DlocalTransportError';
    this.attempts = attempts;
  }
}

export interface DlocalCallOptions {
  method: 'GET' | 'POST';
  /** Path beginning with a slash, e.g. `/payments`. */
  path: string;
  /**
   * Body to serialise, or omitted for a body-less request.
   *
   * `POST /payments/{id}/cancel` genuinely takes no body; the signature then
   * covers the empty string, which is what dLocal's samples do.
   */
  body?: unknown;
  /**
   * Whether re-sending this request is safe.
   *
   * `true` for reads. **Never** `true` for anything that creates a payment or a
   * refund — see the header comment. Default is `false`, so a new call site has
   * to opt in deliberately rather than inherit retries by accident.
   */
  retryable?: boolean;
  timeoutMs?: number;
}

export interface DlocalCallResult<T> {
  data: T;
  status: number;
  /** Which dLocal environment answered. Recorded on payment rows. */
  environment: DlocalEnvironment;
}

/**
 * The `User-Agent` dLocal's header table asks for: application and version.
 *
 * Deliberately says nothing about the host or the runtime. It goes to a third
 * party on every request and there is no reason to tell them more than which
 * application is calling.
 */
const USER_AGENT = 'UniqueKitchen/1.0';

interface ResolvedCredentials {
  baseUrl: string;
  xLogin: string;
  transKey: string;
  secretKey: string;
  environment: DlocalEnvironment;
}

/**
 * Narrows the config's nullable credentials to present ones.
 *
 * `dlocalConfig()` returns them as `string | null` because an unconfigured
 * install is a legitimate state — the storefront runs, checkout works, and the
 * payment step reports itself unavailable. This is the single point where that
 * optionality is resolved, so no call site below has to null-check three times.
 */
function credentials(): ResolvedCredentials {
  const config = dlocalConfig();
  if (!config.configured || !config.xLogin || !config.transKey || !config.secretKey) {
    throw new DlocalNotConfiguredError();
  }
  return {
    baseUrl: config.baseUrl,
    xLogin: config.xLogin,
    transKey: config.transKey,
    secretKey: config.secretKey,
    environment: config.environment,
  };
}

/** Whether dLocal is usable at all, for UI that must degrade rather than throw. */
export function dlocalAvailable(): boolean {
  return dlocalConfig().configured;
}

interface DlocalErrorBody {
  code?: unknown;
  message?: unknown;
  param?: unknown;
}

/**
 * Builds the error for a non-2xx response.
 *
 * A 401 from dLocal arrives with an empty body, and its cause is ambiguous:
 * dLocal's own resolution notes for code 3001 list IP allow-listing first and
 * credentials second. An operator reading "unauthorized" will check the keys,
 * find them correct, and lose an afternoon — so the ambiguity is stated in the
 * message rather than left to be rediscovered.
 */
function apiError(status: number, rawBody: string): DlocalApiError {
  let parsed: DlocalErrorBody | null = null;
  if (rawBody.trim()) {
    try {
      const candidate: unknown = JSON.parse(rawBody);
      if (candidate && typeof candidate === 'object') parsed = candidate as DlocalErrorBody;
    } catch {
      parsed = null;
    }
  }

  const code = typeof parsed?.code === 'number' ? parsed.code : null;
  const message = typeof parsed?.message === 'string' ? parsed.message : null;
  const param = typeof parsed?.param === 'string' ? parsed.param : null;

  const parts = [`dLocal responded ${status}`];
  if (code !== null) parts.push(`code ${code}`);
  if (message) parts.push(message);
  if (param) parts.push(`(param: ${param})`);

  if (status === 401 || status === 403 || code === DLOCAL_INVALID_CREDENTIAL) {
    parts.push(
      '— either the credentials are wrong for this environment, or this server’s outbound IP is not allow-listed in the dLocal dashboard. Check the allow-list first; it is the more common cause and the credentials look identical either way.',
    );
  }

  return new DlocalApiError({ status, code, param, detail: parts.join(' ') });
}

/** Whether a failed attempt is worth repeating, for a request that allows it. */
function worthRetrying(status: number): boolean {
  // 429 and 5xx are transient by definition. A 4xx other than 429 means the
  // request itself is wrong, and sending it again will be wrong again.
  return status === 429 || status >= 500;
}

function backoffMs(attempt: number): number {
  // 250ms, then 1s. Short: a customer is waiting, and the caller's own timeout
  // budget is what ultimately bounds this.
  return attempt === 1 ? 250 : 1_000;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Makes one signed call to dLocal and returns the parsed body.
 *
 * Throws `DlocalNotConfiguredError`, `DlocalApiError` or `DlocalTransportError`
 * — never a bare `fetch` rejection, so callers have a closed set of outcomes to
 * handle.
 */
export async function dlocalCall<T>(options: DlocalCallOptions): Promise<DlocalCallResult<T>> {
  const { baseUrl, xLogin, transKey, secretKey, environment } = credentials();

  // Serialised once, here. The same string is signed and sent.
  const body = options.body === undefined ? '' : JSON.stringify(options.body);
  const url = `${baseUrl}${options.path}`;
  const retryable = options.retryable ?? false;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let lastTransportFailure: unknown = null;

  for (let attempt = 1; attempt <= (retryable ? MAX_ATTEMPTS : 1); attempt += 1) {
    // A fresh timestamp per attempt: dLocal rejects a stale x-date, and a retry
    // may happen more than a second after the first try was signed.
    const date = dlocalDate();
    const headers = dlocalHeaders({ xLogin, transKey, secretKey, date, body, userAgent: USER_AGENT });

    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method,
        headers,
        body: body === '' ? undefined : body,
        signal: AbortSignal.timeout(timeoutMs),
        // Never let a CDN or the runtime serve a cached payment status.
        cache: 'no-store',
        redirect: 'error',
      });
    } catch (cause) {
      lastTransportFailure = cause;
      if (retryable && attempt < MAX_ATTEMPTS) {
        await sleep(backoffMs(attempt));
        continue;
      }
      const reason = cause instanceof Error ? cause.message : 'unknown transport failure';
      throw new DlocalTransportError(
        `dLocal ${options.method} ${options.path} did not complete after ${attempt} attempt(s): ${reason}`,
        attempt,
        cause,
      );
    }

    const text = await response.text();

    if (!response.ok) {
      if (retryable && attempt < MAX_ATTEMPTS && worthRetrying(response.status)) {
        await sleep(backoffMs(attempt));
        continue;
      }
      throw apiError(response.status, text);
    }

    // A 2xx with an unparseable body is a broken contract, not a soft failure:
    // guessing at it could mean treating an unknown state as a good one.
    let data: unknown = null;
    if (text.trim()) {
      try {
        data = JSON.parse(text);
      } catch {
        throw new DlocalApiError({
          status: response.status,
          code: null,
          detail: `dLocal ${options.method} ${options.path} returned ${response.status} with a body that is not JSON`,
        });
      }
    }

    return { data: data as T, status: response.status, environment };
  }

  // Only reachable when every retryable attempt failed at the transport layer.
  const reason = lastTransportFailure instanceof Error ? lastTransportFailure.message : 'unknown';
  throw new DlocalTransportError(
    `dLocal ${options.method} ${options.path} did not complete after ${MAX_ATTEMPTS} attempts: ${reason}`,
    MAX_ATTEMPTS,
    lastTransportFailure,
  );
}
