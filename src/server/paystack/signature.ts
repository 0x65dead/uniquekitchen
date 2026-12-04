/**
 * Paystack webhook signature verification.
 *
 * Paystack signs every webhook with HMAC-SHA512 over the exact raw request
 * body, keyed with the same secret key that authenticates API calls, and
 * sends the hex digest in the `x-paystack-signature` header. Verification is
 * over the bytes as received — parsing and re-serialising JSON would not
 * round-trip, and a digest computed over different bytes is a forgery that
 * happens to be well-formed.
 *
 * The comparison is constant-time and length-checked first: `timingSafeEqual`
 * throws on unequal lengths, and a thrown exception inside a webhook handler
 * would turn a forgery attempt into a retry loop.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

import { paystackConfig } from '@/lib/config';

/** The digest Paystack would compute for these bytes under this secret. */
export function paystackSignature(rawBody: string, secretKey: string): string {
  return createHmac('sha512', secretKey).update(rawBody).digest('hex');
}

/**
 * True when `signature` is Paystack's signature over `rawBody`.
 *
 * False — never a throw — for a missing header, a missing secret (no
 * configuration means nothing can verify), or a digest of the wrong length.
 */
export function verifyPaystackSignature(rawBody: string, signature: string | null): boolean {
  const { secretKey } = paystackConfig();
  if (secretKey === null || signature === null || signature.length === 0) return false;

  const expected = Buffer.from(paystackSignature(rawBody, secretKey), 'utf8');
  const received = Buffer.from(signature, 'utf8');
  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
}
