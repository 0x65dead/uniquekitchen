import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  signMobileHandoffCookie,
  verifyMobileHandoffCookie,
} from '@/lib/mobile-handoff-cookie';

/**
 * The cookie that carries a mobile sign-in flow through the system browser.
 *
 * It holds no secret, but it must not be editable: a tampered challenge would
 * let an attacker bind the handoff to a verifier they chose, and then claim the
 * session the real customer just authenticated. The HMAC is what prevents that,
 * so these tests are about forgery rather than round-tripping.
 */

const ORIGINAL = process.env.SESSION_SECRET;

beforeEach(() => {
  process.env.SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
});

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = ORIGINAL;
});

const CHALLENGE = 'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0';

describe('mobile handoff cookie', () => {
  it('round-trips the challenge and the return path', () => {
    const signed = signMobileHandoffCookie(CHALLENGE, '/account/orders');
    expect(verifyMobileHandoffCookie(signed)).toEqual({
      challenge: CHALLENGE,
      nextPath: '/account/orders',
    });
  });

  it('survives a path with a query string', () => {
    const signed = signMobileHandoffCookie(CHALLENGE, '/shop?sort=price_asc');
    expect(verifyMobileHandoffCookie(signed)?.nextPath).toBe('/shop?sort=price_asc');
  });

  it('rejects a tampered challenge', () => {
    const signed = signMobileHandoffCookie(CHALLENGE, '/account');
    const [, next64, signature] = signed.split('.');
    // Swapping in an attacker-chosen challenge is the attack this cookie exists
    // to stop: it would bind the handoff to a verifier they hold.
    const forged = `AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.${next64}.${signature}`;
    expect(verifyMobileHandoffCookie(forged)).toBeNull();
  });

  it('rejects a tampered return path', () => {
    const signed = signMobileHandoffCookie(CHALLENGE, '/account');
    const [challenge, , signature] = signed.split('.');
    const elsewhere = Buffer.from('/admin').toString('base64url');
    expect(verifyMobileHandoffCookie(`${challenge}.${elsewhere}.${signature}`)).toBeNull();
  });

  it('rejects a stripped signature', () => {
    const signed = signMobileHandoffCookie(CHALLENGE, '/account');
    const [challenge, next64] = signed.split('.');
    expect(verifyMobileHandoffCookie(`${challenge}.${next64}.`)).toBeNull();
    expect(verifyMobileHandoffCookie(`${challenge}.${next64}`)).toBeNull();
  });

  it('rejects a cookie signed with a different secret', () => {
    const signed = signMobileHandoffCookie(CHALLENGE, '/account');
    process.env.SESSION_SECRET = 'a-completely-different-secret-value-32ch';
    expect(verifyMobileHandoffCookie(signed)).toBeNull();
  });

  it('rejects absent and malformed values', () => {
    expect(verifyMobileHandoffCookie(undefined)).toBeNull();
    expect(verifyMobileHandoffCookie('')).toBeNull();
    expect(verifyMobileHandoffCookie('one.two')).toBeNull();
    expect(verifyMobileHandoffCookie('a.b.c.d')).toBeNull();
  });
});
