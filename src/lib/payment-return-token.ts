/**
 * Short-lived capability for the payment-provider return page.
 *
 * Order numbers are sequential and are not credentials. This token authorises
 * only a status view for one persisted payment attempt; it does not grant
 * access to the full order, and it is never evidence that the payment succeeded.
 *
 * Its signature uses SESSION_SECRET with a purpose-specific message. That keeps
 * it cryptographically separate from receipt QR tokens and order-grant cookies.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const PURPOSE = 'unique-kitchen:payment-return:v1';
export const PAYMENT_RETURN_TTL_SECONDS = 6 * 60 * 60;
const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const TOKEN_PATTERN = /^(\d{10})\.([A-Za-z0-9_-]{43})$/;

function hasUsableSecret(secret: string): boolean {
  return typeof secret === 'string' && secret.length >= 32;
}

function signatureFor(
  orderId: string,
  paymentId: string,
  expiresAt: number,
  secret: string,
): Buffer {
  return createHmac('sha256', secret)
    .update(`${PURPOSE}:${orderId}:${paymentId}:${expiresAt}`)
    .digest();
}

/** Create an opaque token bound to one order and one payment-attempt UUID. */
export function createPaymentReturnToken(
  orderId: string,
  paymentId: string,
  secret: string,
  now: Date = new Date(),
): string {
  if (!hasUsableSecret(secret)) {
    throw new Error('SESSION_SECRET must be at least 32 characters');
  }
  if (!orderId || !paymentId) {
    throw new Error('An order id and payment id are required');
  }
  const expiresAt = Math.floor(now.getTime() / 1000) + PAYMENT_RETURN_TTL_SECONDS;
  const signature = signatureFor(orderId, paymentId, expiresAt, secret).toString('base64url');
  return `${expiresAt}.${signature}`;
}

/**
 * Verify format, expiry, and the exact order/payment binding.
 * Malformed and expired values fail closed without throwing.
 */
export function verifyPaymentReturnToken(
  token: string,
  orderId: string,
  paymentId: string,
  secret: string,
  now: Date = new Date(),
): boolean {
  if (!hasUsableSecret(secret) || !orderId || !paymentId || typeof token !== 'string') {
    return false;
  }
  if (token.length > 64) return false;
  const match = TOKEN_PATTERN.exec(token);
  if (!match) return false;

  const expiresAtText = match[1];
  const supplied = match[2];
  if (!expiresAtText || !supplied) return false;

  const expiresAt = Number(expiresAtText);
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= nowSeconds ||
    expiresAt > nowSeconds + PAYMENT_RETURN_TTL_SECONDS + 1
  ) {
    return false;
  }

  if (!SIGNATURE_PATTERN.test(supplied)) return false;

  const expected = signatureFor(orderId, paymentId, expiresAt, secret);
  const actual = Buffer.from(supplied, 'base64url');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Build an absolute, same-origin provider callback with the scoped token. */
export function paymentReturnCallbackUrl(
  baseUrl: string,
  orderNumber: string,
  orderId: string,
  paymentId: string,
  secret: string,
  now: Date = new Date(),
): string {
  const base = baseUrl.replace(/\/+$/, '');
  const url = new URL(
    `/orders/${encodeURIComponent(orderNumber)}/pay/return`,
    `${base}/`,
  );
  url.searchParams.set('rt', createPaymentReturnToken(orderId, paymentId, secret, now));
  return url.toString();
}

/** Next supplies repeated search parameters as arrays; reject those as ambiguous. */
export function singlePaymentReturnToken(
  value: string | string[] | undefined,
): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return null;
  return value;
}
