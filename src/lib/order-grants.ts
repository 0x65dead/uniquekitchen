/**
 * Proof that this browser is the one that placed an order.
 *
 * A guest checkout leaves no account behind, but the customer still has to
 * reach the order they just placed — to pay for it, to retry a failed card, to
 * read the receipt. Order numbers are sequential and therefore guessable, so
 * `/orders/UK-19092026-4` cannot simply trust whoever asks for it.
 *
 * The mechanism is a signed list of order ids in an httpOnly cookie. Each
 * entry is independently signed with the session secret and independently
 * expires, so a tampered or stale entry drops out without taking the rest of
 * the list with it. The cookie is not readable by script and carries no
 * personal data — only opaque ids — and the signature means a client cannot
 * add an id of its own.
 *
 * Deliberately *not* the receipt verification token. That token is printed as
 * a QR code on a document the customer may hand to a delivery driver or a
 * bank, and it grants the deliberately thin `/verify` view. Reusing it as a
 * credential for the full order — address, phone, every line item — would mean
 * photographing a receipt was enough to read all of it.
 *
 * This module is pure so the codec can be tested directly. The cookie I/O
 * lives in `server/order-access.ts`.
 */

import { signResource, verifySignedResource } from './verification';

/** Long enough to cover a bank transfer and a weekend, and then some. */
export const ORDER_GRANT_TTL_SECONDS = 60 * 60 * 24 * 30;

/**
 * How many orders one browser carries proof for.
 *
 * Cookies are capped at about 4 KB by every browser, and an entry is roughly
 * 100 bytes. Twelve is far inside that and is more consecutive guest orders
 * than a real shopper places before signing in; the oldest falls off first.
 */
export const MAX_ORDER_GRANTS = 12;

const ENTRY_SEPARATOR = '~';
const FIELD_SEPARATOR = '.';

/**
 * `.` is safe as a field separator: a UUID contains only hex and hyphens, an
 * expiry is digits, and a base64url signature uses `-` and `_` but never `.`.
 * `~` is a legal cookie octet, so neither needs escaping.
 */
function encodeEntry(resource: string, expiresAt: number, signature: string): string {
  return [resource, String(expiresAt), signature].join(FIELD_SEPARATOR);
}

interface GrantEntry {
  resource: string;
  expiresAt: number;
  signature: string;
  /** The entry exactly as it appeared, so re-emitting it changes nothing. */
  encoded: string;
}

/**
 * Parse and verify, dropping anything that fails.
 *
 * A corrupt cookie is indistinguishable from no cookie, which is the right
 * outcome: the customer is asked to sign in or use their emailed link rather
 * than shown an error about a mechanism they cannot see.
 */
function parseEntries(
  cookieValue: string | null | undefined,
  secret: string,
  now: Date,
): GrantEntry[] {
  if (!cookieValue) return [];

  const entries: GrantEntry[] = [];
  for (const encoded of cookieValue.split(ENTRY_SEPARATOR)) {
    const parts = encoded.split(FIELD_SEPARATOR);
    if (parts.length !== 3) continue;
    const [resource, expiry, signature] = parts as [string, string, string];
    const expiresAt = Number(expiry);
    if (!resource || !signature || !Number.isInteger(expiresAt)) continue;
    if (!verifySignedResource(resource, expiresAt, signature, secret, now)) continue;
    // A repeated id would waste one of the twelve slots on nothing.
    if (entries.some((entry) => entry.resource === resource)) continue;
    entries.push({ resource, expiresAt, signature, encoded });
  }
  return entries;
}

/** The order ids this cookie actually proves, newest first. */
export function readOrderGrants(
  cookieValue: string | null | undefined,
  secret: string,
  now: Date = new Date(),
): string[] {
  return parseEntries(cookieValue, secret, now).map((entry) => entry.resource);
}

/**
 * Add an order to the cookie, returning the new value.
 *
 * The new grant goes to the front; entries already present are re-emitted
 * byte for byte, so each one still expires thirty days after the order it
 * covers was placed rather than being silently renewed every time the
 * customer buys something else. Expired entries are dropped in passing, so
 * the cookie shrinks on its own instead of carrying dead weight until it is
 * full.
 */
export function addOrderGrant(
  cookieValue: string | null | undefined,
  orderId: string,
  secret: string,
  now: Date = new Date(),
): string {
  const signed = signResource(orderId, ORDER_GRANT_TTL_SECONDS, secret);
  const fresh = encodeEntry(signed.resource, signed.expiresAt, signed.signature);
  const existing = parseEntries(cookieValue, secret, now)
    .filter((entry) => entry.resource !== orderId)
    .map((entry) => entry.encoded);

  return [fresh, ...existing].slice(0, MAX_ORDER_GRANTS).join(ENTRY_SEPARATOR);
}
