import { describe, expect, it } from 'vitest';
import {
  AuthError,
  checkPasswordStrength,
  hashPassword,
  hashSessionToken,
  issueAuthToken,
  issueSessionToken,
  needsRehash,
  sessionCookieOptions,
  sessionTtlMs,
  verifyPassword,
} from '@/server/auth';

describe('hashPassword / verifyPassword', () => {
  it('round-trips', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(await verifyPassword('correct horse battery staple', hash)).toBe(true);
  });

  it('rejects the wrong password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(await verifyPassword('incorrect horse battery staple', hash)).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
  });

  it('salts, so identical passwords produce different hashes', async () => {
    const a = await hashPassword('same password here');
    const b = await hashPassword('same password here');
    expect(a).not.toBe(b);
    expect(await verifyPassword('same password here', a)).toBe(true);
    expect(await verifyPassword('same password here', b)).toBe(true);
  });

  it('records its parameters in the hash string', async () => {
    const hash = await hashPassword('a password long enough');
    expect(hash.startsWith('scrypt$32768$8$1$')).toBe(true);
    expect(hash.split('$')).toHaveLength(6);
  });

  it('normalises unicode so the same typed password always matches', async () => {
    // U+00E9 vs U+0065 U+0301 — visually identical, different bytes.
    const composed = 'café password';
    const decomposed = 'café password';
    const hash = await hashPassword(composed);
    expect(await verifyPassword(decomposed, hash)).toBe(true);
  });

  it('returns false for a corrupt stored hash rather than throwing', async () => {
    for (const bad of [
      '',
      'not-a-hash',
      'scrypt$32768$8$1$onlyfiveparts',
      'bcrypt$32768$8$1$c2FsdA$aGFzaA',
      'scrypt$abc$8$1$c2FsdA$aGFzaA',
      'scrypt$32768$8$1$$aGFzaA',
    ]) {
      expect(await verifyPassword('anything', bad)).toBe(false);
    }
  });

  it('refuses absurd parameters from a tampered row instead of allocating gigabytes', async () => {
    const hostile = 'scrypt$1073741824$64$64$c2FsdA$aGFzaA';
    expect(await verifyPassword('anything', hostile)).toBe(false);
  });

  it('refuses an unbounded password as a denial-of-service guard', async () => {
    await expect(hashPassword('x'.repeat(2000))).rejects.toBeInstanceOf(AuthError);
  });
});

describe('needsRehash', () => {
  it('flags a hash made with weaker parameters', () => {
    expect(needsRehash('scrypt$16384$8$1$c2FsdA$aGFzaA')).toBe(true);
    expect(needsRehash('scrypt$32768$8$1$c2FsdA$aGFzaA')).toBe(false);
    expect(needsRehash('garbage')).toBe(true);
  });
});

describe('checkPasswordStrength', () => {
  it('accepts a long passphrase with no composition rules', () => {
    expect(checkPasswordStrength('my kitchen is green')).toBeNull();
  });

  it('rejects short passwords', () => {
    expect(checkPasswordStrength('short')?.code).toBe('TOO_SHORT');
    expect(checkPasswordStrength('123456789')?.code).toBe('TOO_SHORT');
  });

  it('rejects the passwords that appear in every breach list', () => {
    expect(checkPasswordStrength('password123')?.code).toBe('TOO_COMMON');
    expect(checkPasswordStrength('Nigeria123')?.code).toBe('TOO_COMMON');
  });

  it('rejects an unreasonably long password', () => {
    expect(checkPasswordStrength('x'.repeat(201))?.code).toBe('TOO_LONG');
  });
});

describe('session tokens', () => {
  it('never stores the raw token', () => {
    const session = issueSessionToken(60_000);
    expect(session.tokenHash).not.toBe(session.token);
    expect(session.tokenHash).toBe(hashSessionToken(session.token));
  });

  it('produces unique, URL-safe tokens', () => {
    const tokens = new Set(Array.from({ length: 300 }, () => issueSessionToken(60_000).token));
    expect(tokens.size).toBe(300);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9._-]+$/);
    }
  });

  it('sets the expiry from the requested ttl', () => {
    const before = Date.now();
    const session = issueSessionToken(3_600_000);
    expect(session.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 3_600_000);
    expect(session.expiresAt.getTime()).toBeLessThan(before + 3_600_000 + 5_000);
  });

  it('expires staff sessions sooner than customer sessions', () => {
    expect(sessionTtlMs('ADMIN')).toBeLessThan(sessionTtlMs('CUSTOMER'));
    expect(sessionTtlMs('STAFF')).toBeLessThan(sessionTtlMs('CUSTOMER'));
  });

  it('issues single-use auth tokens the same way', () => {
    const token = issueAuthToken(30);
    expect(token.tokenHash).toBe(hashSessionToken(token.token));
    expect(token.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });
});

describe('sessionCookieOptions', () => {
  it('is httpOnly so script cannot read the session', () => {
    const options = sessionCookieOptions(new Date(Date.now() + 1000), true);
    expect(options.httpOnly).toBe(true);
    expect(options.secure).toBe(true);
    expect(options.path).toBe('/');
  });

  it('uses sameSite lax so the Paystack return redirect keeps the customer signed in', () => {
    expect(sessionCookieOptions(new Date(), true).sameSite).toBe('lax');
  });
});
