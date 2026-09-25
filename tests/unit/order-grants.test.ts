/**
 * Order grants — the cookie that proves this browser placed an order.
 *
 * Order numbers are sequential, so `/orders/UK-19092026-4` is a guess away
 * from `UK-19092026-3`. This cookie is the whole reason guessing does not
 * work for a guest checkout, which makes it a credential, and the tests below
 * are written as attacks on it rather than as a tour of its happy path.
 *
 * The three properties that matter: a client cannot mint an entry it was not
 * given; one bad entry cannot poison the good ones beside it; and re-emitting
 * the cookie does not silently extend anything's life.
 */

import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  addOrderGrant,
  MAX_ORDER_GRANTS,
  ORDER_GRANT_TTL_SECONDS,
  readOrderGrants,
} from '@/lib/order-grants';
/** `signResource` refuses anything under 32 characters, as it should. */
const SECRET = 'a'.repeat(32);
const OTHER_SECRET = 'b'.repeat(32);

const ORDER_A = '11111111-1111-4111-8111-111111111111';
const ORDER_B = '22222222-2222-4222-8222-222222222222';
const ORDER_C = '33333333-3333-4333-8333-333333333333';

function entry(resource: string, expiresAt: number, signature: string): string {
  return `${resource}.${expiresAt}.${signature}`;
}

/**
 * An entry whose signature is genuinely valid and whose time is simply up.
 *
 * `signResource` will not produce one — it only signs into the future — so the
 * HMAC is built here over the same `resource:expiresAt` string the verifier
 * recomputes. The point is to isolate expiry: a test using a forged signature
 * instead would pass for the wrong reason.
 */
function expiredEntry(resource: string, secret = SECRET): string {
  const past = Math.floor(Date.now() / 1000) - 3600;
  const signature = createHmac('sha256', secret).update(`${resource}:${past}`).digest('base64url');
  return entry(resource, past, signature);
}

describe('readOrderGrants', () => {
  it('reads back an order that was granted', () => {
    const cookie = addOrderGrant(null, ORDER_A, SECRET);
    expect(readOrderGrants(cookie, SECRET)).toEqual([ORDER_A]);
  });

  it('treats a missing cookie as no grants', () => {
    expect(readOrderGrants(null, SECRET)).toEqual([]);
    expect(readOrderGrants(undefined, SECRET)).toEqual([]);
    expect(readOrderGrants('', SECRET)).toEqual([]);
  });

  it('rejects an entry a client made up', () => {
    // No signature a client can compute, so it invents one.
    const forged = entry(ORDER_A, Math.floor(Date.now() / 1000) + 3600, 'not-a-real-signature');
    expect(readOrderGrants(forged, SECRET)).toEqual([]);
  });

  it('rejects an entry signed with a different secret', () => {
    // The shape of an attacker who had the old secret after a rotation.
    const cookie = addOrderGrant(null, ORDER_A, OTHER_SECRET);
    expect(readOrderGrants(cookie, SECRET)).toEqual([]);
  });

  it('rejects an entry whose order id was swapped after signing', () => {
    const cookie = addOrderGrant(null, ORDER_A, SECRET);
    const tampered = cookie.replace(ORDER_A, ORDER_B);
    // The signature covers the id, so changing the id invalidates it. Without
    // this the cookie would be a list of ids a client could simply rewrite.
    expect(readOrderGrants(tampered, SECRET)).toEqual([]);
  });

  it('rejects an entry whose expiry was pushed into the future after signing', () => {
    const cookie = addOrderGrant(null, ORDER_A, SECRET);
    const [resource, expiry, signature] = cookie.split('.') as [string, string, string];
    const extended = entry(resource, Number(expiry) + 86_400, signature);
    // The signature covers the expiry too, so a grant cannot be renewed by
    // editing the number next to it.
    expect(readOrderGrants(extended, SECRET)).toEqual([]);
  });

  it('drops an expired entry', () => {
    expect(readOrderGrants(expiredEntry(ORDER_A), SECRET)).toEqual([]);
  });

  it('honours an explicit clock, so expiry is not only a wall-clock accident', () => {
    const cookie = addOrderGrant(null, ORDER_A, SECRET);
    const wellPast = new Date(Date.now() + (ORDER_GRANT_TTL_SECONDS + 60) * 1000);
    expect(readOrderGrants(cookie, SECRET, wellPast)).toEqual([]);
  });

  it('keeps the good entries beside a malformed one', () => {
    const good = addOrderGrant(null, ORDER_A, SECRET);
    // Two fields instead of three, a forged triple, and an empty segment.
    const poisoned = [`${ORDER_B}.123`, good, 'x.y.z', ''].join('~');
    // One bad entry must not cost the customer access to a real order.
    expect(readOrderGrants(poisoned, SECRET)).toEqual([ORDER_A]);
  });

  it('ignores a repeated id rather than spending two slots on it', () => {
    const one = addOrderGrant(null, ORDER_A, SECRET);
    const doubled = [one, one].join('~');
    expect(readOrderGrants(doubled, SECRET)).toEqual([ORDER_A]);
  });
});

describe('addOrderGrant', () => {
  it('puts the newest order first and keeps the earlier ones', () => {
    let cookie = addOrderGrant(null, ORDER_A, SECRET);
    cookie = addOrderGrant(cookie, ORDER_B, SECRET);
    cookie = addOrderGrant(cookie, ORDER_C, SECRET);
    expect(readOrderGrants(cookie, SECRET)).toEqual([ORDER_C, ORDER_B, ORDER_A]);
  });

  it('re-emits an existing entry byte for byte, so nothing is silently renewed', () => {
    const first = addOrderGrant(null, ORDER_A, SECRET);
    const second = addOrderGrant(first, ORDER_B, SECRET);

    // A shopper who buys again on day 29 must not thereby extend the first
    // order's grant to day 59. The original entry has to survive unchanged.
    expect(second.endsWith(first)).toBe(true);
    expect(second.split('~')).toContain(first);
  });

  it('moves a re-granted order to the front without duplicating it', () => {
    let cookie = addOrderGrant(null, ORDER_A, SECRET);
    cookie = addOrderGrant(cookie, ORDER_B, SECRET);
    cookie = addOrderGrant(cookie, ORDER_A, SECRET);

    expect(readOrderGrants(cookie, SECRET)).toEqual([ORDER_A, ORDER_B]);
  });

  it('caps the list, dropping the oldest', () => {
    let cookie: string | null = null;
    const ids = Array.from(
      { length: MAX_ORDER_GRANTS + 3 },
      (_, index) => `4${index.toString().padStart(7, '0')}-4444-4444-8444-444444444444`,
    );
    for (const id of ids) cookie = addOrderGrant(cookie, id, SECRET);

    const kept = readOrderGrants(cookie, SECRET);
    expect(kept).toHaveLength(MAX_ORDER_GRANTS);
    // Newest first, so the three that fell off are the three oldest.
    expect(kept[0]).toBe(ids[ids.length - 1]);
    expect(kept).not.toContain(ids[0]);
  });

  it('stays inside a browser cookie budget when full', () => {
    let cookie: string | null = null;
    for (let index = 0; index < MAX_ORDER_GRANTS; index += 1) {
      cookie = addOrderGrant(
        cookie,
        `5${index.toString().padStart(7, '0')}-5555-4555-8555-555555555555`,
        SECRET,
      );
    }
    // Browsers cap a cookie at roughly 4KB and silently drop the whole thing
    // when it is exceeded — which would log every guest out of every order at
    // once, with nothing in any log to say why.
    expect(cookie!.length).toBeLessThan(3000);
  });

  it('sweeps expired entries out while adding a new one', () => {
    const stale = [expiredEntry(ORDER_B), expiredEntry(ORDER_C)].join('~');
    const cookie = addOrderGrant(stale, ORDER_A, SECRET);

    expect(readOrderGrants(cookie, SECRET)).toEqual([ORDER_A]);
    // Dead weight is gone from the stored value too, not merely filtered on
    // read — otherwise the cookie fills with entries that grant nothing.
    expect(cookie.split('~')).toHaveLength(1);
  });

  it('grants a thirty-day life', () => {
    const cookie = addOrderGrant(null, ORDER_A, SECRET);
    const expiresAt = Number(cookie.split('.')[1]);
    const seconds = expiresAt - Math.floor(Date.now() / 1000);
    expect(seconds).toBeGreaterThan(ORDER_GRANT_TTL_SECONDS - 10);
    expect(seconds).toBeLessThanOrEqual(ORDER_GRANT_TTL_SECONDS);
  });
});
