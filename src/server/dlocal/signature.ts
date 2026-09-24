/**
 * dLocal request signing, and verification of dLocal's notifications.
 *
 * Both directions use the same construction, which is why they share one
 * primitive here rather than being written twice:
 *
 *     HMAC-SHA256( secretKey, x-login + x-date + requestBody )
 *
 * concatenated with **no delimiters** and emitted as lowercase hexadecimal.
 * Verified against dLocal's own Java, PHP, Python, Ruby and TypeScript samples
 * on the signature page — every one of them produces lowercase hex over the
 * UTF-8 bytes of that concatenation (`%02x`, `hexdigest()`, `digest('hex')`).
 * See docs/DLOCAL-VERIFIED.md section 1 for the quoted sources.
 *
 * For inbound notifications dLocal signs with *our* x-login and *our* secret
 * key, over the `X-Date` header and raw body of the notification it is sending
 * (section 8, quoted verbatim). So verification is not a different algorithm —
 * it is this same function, recomputed and compared.
 *
 * This module deliberately reads no configuration. Every value arrives as an
 * argument, which keeps it a pure function of its inputs and therefore testable
 * without credentials, without network, and without a populated environment.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

/** `X-Version`, quoted from the header table: "Current API Version number: 2.1". */
export const DLOCAL_API_VERSION = '2.1';

/**
 * The `Authorization` scheme, exactly as documented:
 * `V2-HMAC-SHA256, Signature: <signature>`.
 */
const AUTHORIZATION_SCHEME = 'V2-HMAC-SHA256';

/** A hex SHA-256 digest: 64 hex characters and nothing else. */
const HEX_DIGEST = /^[0-9a-f]{64}$/i;

/**
 * Parses `V2-HMAC-SHA256, Signature: <hex>`.
 *
 * Whitespace around the comma and colon is tolerated because header formatting
 * is not something we control, but the scheme name and the digest shape are
 * not: anything else is rejected rather than coerced. Case-insensitive on the
 * hex only — the scheme is compared exactly.
 */
const AUTHORIZATION_HEADER = /^V2-HMAC-SHA256\s*,\s*Signature\s*:\s*([0-9a-fA-F]{64})$/;

export interface DlocalSignatureInput {
  /** Our merchant x-login. Signed, and also sent as the `X-Login` header. */
  xLogin: string;
  /**
   * The `X-Date` value — ISO 8601 with milliseconds and a `Z` suffix, e.g.
   * `2018-07-12T13:46:28.629Z`.
   *
   * This exact string must also be sent as the header. It is a signature input,
   * so a header that disagrees with what was signed by even one character
   * fails, and dLocal lists a wrong `x-date` as a known cause of rejection.
   * Passing it as a value rather than reading the clock in here is what makes
   * that impossible to get wrong.
   */
  date: string;
  /**
   * The request body **exactly as it will be transmitted**, or `''` for a
   * body-less request such as `POST /payments/{id}/cancel`.
   *
   * Serialise once and sign that same string. Re-serialising for the wire would
   * risk a different key order or spacing, and the signature covers the bytes,
   * not the meaning.
   */
  body: string;
  /** The merchant secret key. Never sent as a header, never logged. */
  secretKey: string;
}

/**
 * The lowercase hex HMAC. The one primitive; everything else here wraps it.
 */
export function dlocalSignature({ xLogin, date, body, secretKey }: DlocalSignatureInput): string {
  return createHmac('sha256', secretKey).update(`${xLogin}${date}${body}`, 'utf8').digest('hex');
}

/** Wraps a bare signature in the documented `Authorization` value. */
export function dlocalAuthorization(signature: string): string {
  return `${AUTHORIZATION_SCHEME}, Signature: ${signature}`;
}

/**
 * The current time in the format `X-Date` requires.
 *
 * `toISOString()` yields `2018-07-12T13:46:28.629Z` — millisecond precision,
 * `Z` suffix — which is the documented example exactly, and is what dLocal's
 * own TypeScript sample uses. Takes an optional clock so tests can pin it.
 */
export function dlocalDate(now: Date = new Date()): string {
  return now.toISOString();
}

export interface DlocalHeaderInput extends DlocalSignatureInput {
  /** Our merchant x-trans-key. Sent as a header; not part of the signature. */
  transKey: string;
  /** Identifies this application to dLocal, per the `User-Agent` row. */
  userAgent: string;
}

/**
 * Every header a signed dLocal request needs.
 *
 * `Content-Type` is sent even for body-less requests: the header table says
 * "Always complete application/json" without qualification, and sending it
 * costs nothing.
 */
export function dlocalHeaders(input: DlocalHeaderInput): Record<string, string> {
  return {
    'X-Date': input.date,
    'X-Login': input.xLogin,
    'X-Trans-Key': input.transKey,
    'X-Version': DLOCAL_API_VERSION,
    'User-Agent': input.userAgent,
    'Content-Type': 'application/json',
    Authorization: dlocalAuthorization(dlocalSignature(input)),
  };
}

export interface NotificationVerificationInput {
  /** The `Authorization` header exactly as received. `null` when absent. */
  authorization: string | null | undefined;
  /** The `X-Date` header exactly as received. `null` when absent. */
  date: string | null | undefined;
  /**
   * The **raw** request body, before any JSON parsing.
   *
   * Parsing and re-serialising will not reproduce dLocal's bytes — key order,
   * spacing and number formatting are all free to change — and the signature
   * covers bytes. Reading the raw body first is a hard requirement of the
   * handler, not a preference.
   */
  rawBody: string;
  xLogin: string;
  secretKey: string;
}

/**
 * Whether a notification really came from dLocal.
 *
 * A `false` here means the request must be refused outright. The notification
 * body is the only thing that moves an order to PAID, so an unverified caller
 * that got through would be able to mark any order paid for free — which is
 * precisely why dLocal's own example handler, which never checks this header,
 * is not the model for ours.
 *
 * The comparison is constant-time. Comparing digests with `===` leaks, through
 * timing, how long a prefix of a forged signature was correct, which is enough
 * to recover a valid one byte by byte. Digests are compared as bytes rather
 * than as text so that hex casing cannot cause a spurious mismatch; the length
 * guard before it is safe to leak, since a SHA-256 digest is always 32 bytes.
 */
export function verifyNotificationSignature({
  authorization,
  date,
  rawBody,
  xLogin,
  secretKey,
}: NotificationVerificationInput): boolean {
  if (!authorization || !date) return false;

  const parsed = AUTHORIZATION_HEADER.exec(authorization.trim());
  if (!parsed?.[1]) return false;

  const received = Buffer.from(parsed[1], 'hex');
  const expected = Buffer.from(dlocalSignature({ xLogin, date, body: rawBody, secretKey }), 'hex');

  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** Exported for tests and for diagnostics that need to report a malformed header. */
export function isHexDigest(value: string): boolean {
  return HEX_DIGEST.test(value);
}
