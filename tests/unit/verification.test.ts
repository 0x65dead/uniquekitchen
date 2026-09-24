import { describe, expect, it } from 'vitest';
import {
  VerificationError,
  deriveVerificationToken,
  randomVerificationToken,
  signResource,
  verificationUrl,
  verifySignedResource,
  verifyToken,
} from '@/lib/verification';

const SECRET = 'a'.repeat(48);
const OTHER_SECRET = 'b'.repeat(48);

describe('deriveVerificationToken', () => {
  it('is deterministic for a given order and secret', () => {
    expect(deriveVerificationToken('UK-14092026-1', SECRET)).toBe(
      deriveVerificationToken('UK-14092026-1', SECRET),
    );
  });

  it('differs per order, so one receipt link does not open another', () => {
    expect(deriveVerificationToken('UK-14092026-1', SECRET)).not.toBe(
      deriveVerificationToken('UK-14092026-2', SECRET),
    );
  });

  it('differs per secret, so rotating the key invalidates guessed tokens', () => {
    expect(deriveVerificationToken('UK-14092026-1', SECRET)).not.toBe(
      deriveVerificationToken('UK-14092026-1', OTHER_SECRET),
    );
  });

  it('produces a URL-safe token of usable length', () => {
    const token = deriveVerificationToken('UK-14092026-1', SECRET);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token).toHaveLength(32);
  });

  it('refuses a weak secret instead of silently signing with it', () => {
    expect(() => deriveVerificationToken('UK-14092026-1', 'short')).toThrow(VerificationError);
    expect(() => deriveVerificationToken('UK-14092026-1', '')).toThrow(VerificationError);
  });
});

describe('verifyToken', () => {
  it('accepts the matching token', () => {
    const token = deriveVerificationToken('UK-14092026-1', SECRET);
    expect(verifyToken(token, token)).toBe(true);
  });

  it('rejects a token for a different order', () => {
    expect(
      verifyToken(
        deriveVerificationToken('UK-14092026-2', SECRET),
        deriveVerificationToken('UK-14092026-1', SECRET),
      ),
    ).toBe(false);
  });

  it('rejects empty, mismatched-length and non-string input', () => {
    expect(verifyToken('', '')).toBe(false);
    expect(verifyToken('abc', 'abcd')).toBe(false);
    expect(verifyToken(undefined as unknown as string, 'abcd')).toBe(false);
    expect(verifyToken('abcd', null as unknown as string)).toBe(false);
  });
});

describe('randomVerificationToken', () => {
  it('does not repeat', () => {
    const tokens = new Set(Array.from({ length: 500 }, () => randomVerificationToken()));
    expect(tokens.size).toBe(500);
  });
});

describe('verificationUrl', () => {
  it('builds the QR target', () => {
    expect(verificationUrl('https://uniquekitchen.ng', 'UK-14092026-1', 'tok123')).toBe(
      'https://uniquekitchen.ng/verify/UK-14092026-1?t=tok123',
    );
  });

  it('encodes the order number so a crafted value cannot escape the path', () => {
    const url = verificationUrl('https://uniquekitchen.ng', 'UK-14092026-1/../admin', 'tok');
    expect(url).not.toContain('/admin');
  });
});

describe('signResource', () => {
  it('round-trips a valid signature', () => {
    const signed = signResource('media/private/abc', 300, SECRET);
    expect(verifySignedResource(signed.resource, signed.expiresAt, signed.signature, SECRET)).toBe(
      true,
    );
  });

  it('rejects an expired signature', () => {
    const signed = signResource('media/private/abc', 60, SECRET);
    const later = new Date(Date.now() + 61_000);
    expect(
      verifySignedResource(signed.resource, signed.expiresAt, signed.signature, SECRET, later),
    ).toBe(false);
  });

  it('rejects a tampered resource path', () => {
    const signed = signResource('media/private/abc', 300, SECRET);
    expect(
      verifySignedResource('media/private/someone-else', signed.expiresAt, signed.signature, SECRET),
    ).toBe(false);
  });

  it('rejects an extended expiry', () => {
    const signed = signResource('media/private/abc', 300, SECRET);
    expect(
      verifySignedResource(signed.resource, signed.expiresAt + 86_400, signed.signature, SECRET),
    ).toBe(false);
  });

  it('rejects a signature made with a different secret', () => {
    const signed = signResource('media/private/abc', 300, OTHER_SECRET);
    expect(verifySignedResource(signed.resource, signed.expiresAt, signed.signature, SECRET)).toBe(
      false,
    );
  });

  it('refuses a weak secret or a nonsensical ttl', () => {
    expect(() => signResource('x', 300, 'short')).toThrow(VerificationError);
    expect(() => signResource('x', 0, SECRET)).toThrow(VerificationError);
    expect(() => signResource('x', -5, SECRET)).toThrow(VerificationError);
  });
});
