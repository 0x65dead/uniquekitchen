/**
 * Signed receipt verification tokens.
 *
 * Every order carries a `verification_token`. The receipt QR code encodes
 *   {APP_URL}/verify/{orderNumber}?t={token}
 * and the public verification page checks the token before showing anything.
 *
 * Why a token at all: order numbers are sequential and therefore guessable.
 * Without a secret component, anyone could enumerate UK-14092026-1..N and read
 * other customers' receipts. The token is derived from the order number with
 * an HMAC keyed by a server-side secret, so it cannot be computed by a client,
 * and it is compared in constant time.
 *
 * The verification page shows only non-sensitive data: order number, date,
 * payment state, item count, total. No address, no phone, no email, no card
 * data — a QR code can be photographed by anyone standing near the receipt.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const TOKEN_BYTES = 18; // 144 bits, 24 base64url characters

export class VerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VerificationError';
  }
}

/**
 * Derive the verification token for an order.
 *
 * Deterministic, so the token can be recomputed rather than stored — but we
 * store it anyway, so the secret can be rotated without invalidating receipts
 * that customers already hold.
 */
export function deriveVerificationToken(orderNumber: string, secret: string): string {
  if (!secret || secret.length < 32) {
    throw new VerificationError(
      'RECEIPT_TOKEN_SECRET must be set to at least 32 characters',
    );
  }
  return createHmac('sha256', secret)
    .update(`receipt:${orderNumber}`)
    .digest('base64url')
    .slice(0, 32);
}

/** A random token, for cases where a non-derivable value is wanted. */
export function randomVerificationToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/**
 * Compare a supplied token against the stored one in constant time.
 * Length mismatch short-circuits, which leaks only the length — not the value.
 */
export function verifyToken(supplied: string, stored: string): boolean {
  if (typeof supplied !== 'string' || typeof stored !== 'string') return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(stored);
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

/** The absolute URL a receipt QR code points at. */
export function verificationUrl(baseUrl: string, orderNumber: string, token: string): string {
  const url = new URL(`/verify/${encodeURIComponent(orderNumber)}`, baseUrl);
  url.searchParams.set('t', token);
  return url.toString();
}

/**
 * Sign a short-lived URL, used for private media access (customer kitchen
 * photos) where a bearer link is handed to the browser.
 *
 * The signature covers the resource and the expiry, so neither can be changed
 * without invalidating it.
 */
export interface SignedResource {
  resource: string;
  expiresAt: number;
  signature: string;
}

export function signResource(resource: string, ttlSeconds: number, secret: string): SignedResource {
  if (!secret || secret.length < 32) {
    throw new VerificationError('signing secret must be at least 32 characters');
  }
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new VerificationError(`ttlSeconds must be a positive whole number, got ${ttlSeconds}`);
  }
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  const signature = createHmac('sha256', secret)
    .update(`${resource}:${expiresAt}`)
    .digest('base64url');
  return { resource, expiresAt, signature };
}

export function verifySignedResource(
  resource: string,
  expiresAt: number,
  signature: string,
  secret: string,
  now: Date = new Date(),
): boolean {
  if (!Number.isFinite(expiresAt)) return false;
  if (expiresAt * 1000 <= now.getTime()) return false;
  const expected = createHmac('sha256', secret)
    .update(`${resource}:${expiresAt}`)
    .digest('base64url');
  return verifyToken(signature, expected);
}
