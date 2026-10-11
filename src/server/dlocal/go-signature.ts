/**
 * dLocal **Go** notification signing — a different construction from payins.
 *
 * It lives in its own module, next to `signature.ts` rather than inside it,
 * because the two schemes share a header format and nothing else:
 *
 *     payins:  HMAC-SHA256( secretKey, x-login + x-date + body )
 *     Go:      HMAC-SHA256( goSecretKey, goApiKey + body )
 *
 * Go has no `X-Date` component, and the key that identifies the merchant is the
 * Go API key rather than the payins x-login. Folding them into one function
 * with optional parameters is how a webhook ends up verified against the wrong
 * secret — which is to say, not verified at all. Keeping them apart means a
 * caller has to name the provider, and the typechecker makes it name it once.
 *
 * Source: the dLocal Go notification documentation supplied with this task and
 * recorded in `docs/DLOCAL-GO-VERIFIED.md` §5 — the authorization header takes
 * the form `V2-HMAC-SHA256, Signature: <hex-signature>`, and the signature is
 * HMAC-SHA256 with the Go secret key over the API key concatenated with the
 * exact raw request body.
 *
 * Like `signature.ts`, this module reads no configuration: every value arrives
 * as an argument, so it is a pure function of its inputs and testable without
 * credentials, without network and without a populated environment.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

/** The scheme name, shared with payins; the signature underneath is not. */
const AUTHORIZATION_SCHEME = 'V2-HMAC-SHA256';

/**
 * Parses `V2-HMAC-SHA256, Signature: <hex>`.
 *
 * Whitespace around the comma and the colon is tolerated because header
 * formatting is not ours to control. The scheme name and the digest shape are
 * not tolerated: anything else is rejected rather than coerced, so a caller
 * cannot get through with an empty signature or a truncated digest.
 */
const AUTHORIZATION_HEADER = /^V2-HMAC-SHA256\s*,\s*Signature\s*:\s*([0-9a-fA-F]{64})$/;

export interface DlocalGoSignatureInput {
  /** The Go API key. Identifies the merchant, and is the signed prefix. */
  apiKey: string;
  /**
   * The notification body **exactly as received**, before any JSON parsing.
   *
   * `JSON.parse` followed by `JSON.stringify` does not round-trip byte for
   * byte — key order, spacing and number formatting are all free to change —
   * and the HMAC covers bytes, not meaning. Reading the raw body first is a
   * hard requirement of the handler, not a preference.
   */
  rawBody: string;
  /** The Go secret key. Never sent as a header, never logged. */
  secretKey: string;
}

/** The lowercase hex HMAC. The one primitive; everything else here wraps it. */
export function dlocalGoSignature({ apiKey, rawBody, secretKey }: DlocalGoSignatureInput): string {
  return createHmac('sha256', secretKey).update(`${apiKey}${rawBody}`, 'utf8').digest('hex');
}

/** Wraps a bare signature in the documented `Authorization` value. */
export function dlocalGoAuthorization(signature: string): string {
  return `${AUTHORIZATION_SCHEME}, Signature: ${signature}`;
}

export interface GoNotificationVerificationInput extends DlocalGoSignatureInput {
  /** The `Authorization` header exactly as received. `null` when absent. */
  authorization: string | null | undefined;
}

/**
 * Whether a notification really came from dLocal Go.
 *
 * A `false` here means the request must be refused outright. This header is the
 * only thing standing between the notification endpoint and anyone who can
 * guess a payment id, and the endpoint's whole purpose is to decide that money
 * arrived.
 *
 * The comparison is constant-time. Comparing digests with `===` leaks, through
 * timing, how long a prefix of a forged signature was correct, which is enough
 * to recover a valid one byte by byte. Digests are compared as bytes rather
 * than as text so hex casing cannot cause a spurious mismatch; the length
 * guard before it is safe to leak, since a SHA-256 digest is always 32 bytes.
 */
export function verifyGoNotificationSignature({
  authorization,
  apiKey,
  rawBody,
  secretKey,
}: GoNotificationVerificationInput): boolean {
  if (!authorization) return false;
  if (!apiKey || !secretKey) return false;

  const parsed = AUTHORIZATION_HEADER.exec(authorization.trim());
  if (!parsed?.[1]) return false;

  const received = Buffer.from(parsed[1], 'hex');
  const expected = Buffer.from(dlocalGoSignature({ apiKey, rawBody, secretKey }), 'hex');

  return received.length === expected.length && timingSafeEqual(received, expected);
}
