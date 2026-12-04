/**
 * Paystack webhook signature verification.
 *
 * This HMAC is the only thing standing between the internet and "mark this
 * order paid", so the tests are adversarial on purpose: tampered bodies,
 * wrong keys, truncated digests, and the empty cases that must return false
 * rather than throw (a throw inside the webhook handler would turn a
 * forgery attempt into a provider retry loop).
 */

import { createHmac } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { paystackSignature, verifyPaystackSignature } from '@/server/paystack/signature';

const SECRET = 'sk_test_zztest_secret';
const BODY = JSON.stringify({ event: 'charge.success', data: { reference: 'UK-1', amount: 500000 } });

function sign(body: string, key: string): string {
  return createHmac('sha512', key).update(body).digest('hex');
}

beforeEach(() => {
  process.env.PAYSTACK_SECRET_KEY = SECRET;
});

afterEach(() => {
  delete process.env.PAYSTACK_SECRET_KEY;
});

describe('verifyPaystackSignature', () => {
  it('accepts a signature Paystack would produce', () => {
    expect(verifyPaystackSignature(BODY, sign(BODY, SECRET))).toBe(true);
  });

  it('rejects a tampered body under the original signature', () => {
    const tampered = BODY.replace('500000', '500');
    expect(verifyPaystackSignature(tampered, sign(BODY, SECRET))).toBe(false);
  });

  it('rejects a signature made with the wrong key', () => {
    expect(verifyPaystackSignature(BODY, sign(BODY, 'sk_test_someone_elses_key'))).toBe(false);
  });

  it('rejects a missing signature header', () => {
    expect(verifyPaystackSignature(BODY, null)).toBe(false);
    expect(verifyPaystackSignature(BODY, '')).toBe(false);
  });

  it('rejects a truncated digest without throwing', () => {
    const good = sign(BODY, SECRET);
    expect(() => verifyPaystackSignature(BODY, good.slice(0, 32))).not.toThrow();
    expect(verifyPaystackSignature(BODY, good.slice(0, 32))).toBe(false);
  });

  it('rejects everything when no secret is configured', () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    expect(verifyPaystackSignature(BODY, sign(BODY, SECRET))).toBe(false);
  });

  it('signs over the raw bytes, not a re-serialisation', () => {
    // Whitespace and key order are part of the signed bytes: a body that
    // parses to the same JSON but differs on the wire must not verify.
    const spaced = '{ "event": "charge.success", "data": { "reference": "UK-1", "amount": 500000 } }';
    expect(verifyPaystackSignature(spaced, sign(BODY, SECRET))).toBe(false);
    expect(verifyPaystackSignature(spaced, sign(spaced, SECRET))).toBe(true);
  });
});

describe('paystackSignature', () => {
  it('is the HMAC-SHA512 hex digest of the body', () => {
    expect(paystackSignature(BODY, SECRET)).toBe(sign(BODY, SECRET));
    expect(paystackSignature(BODY, SECRET)).toMatch(/^[0-9a-f]{128}$/);
  });
});
