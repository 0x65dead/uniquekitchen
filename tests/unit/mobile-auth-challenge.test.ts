import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';

import { isValidChallenge } from '@/server/mobile-auth';

/**
 * The challenge format, which is the contract between the Android app's
 * MobileAuth.challengeFor() and the server.
 *
 * Both sides compute base64url(SHA-256(verifier)) independently, in different
 * languages, with a hand-written encoder on the Android side. If the two ever
 * disagree, Google sign-in in the app fails with no useful message — so the
 * shape is asserted here and the exact value is pinned in MobileAuthTest.
 */
describe('mobile auth challenge', () => {
  it('accepts what the Android client produces', () => {
    const challenge = createHash('sha256').update('abc').digest('base64url');
    // The same constant MobileAuthTest pins on the Java side.
    expect(challenge).toBe('ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
    expect(isValidChallenge(challenge)).toBe(true);
  });

  it('accepts any base64url SHA-256 digest', () => {
    for (const input of ['', 'a', 'a longer verifier value', '🔑']) {
      expect(isValidChallenge(createHash('sha256').update(input).digest('base64url'))).toBe(true);
    }
  });

  it('rejects anything that is not one', () => {
    expect(isValidChallenge(null)).toBe(false);
    expect(isValidChallenge('')).toBe(false);
    // Padded base64, standard (non-url) alphabet, and wrong lengths are all
    // signs of a client that is not ours.
    expect(isValidChallenge(createHash('sha256').update('x').digest('base64'))).toBe(false);
    expect(isValidChallenge('short')).toBe(false);
    expect(isValidChallenge('A'.repeat(44))).toBe(false);
    expect(isValidChallenge('A'.repeat(42))).toBe(false);
    expect(isValidChallenge(`${'A'.repeat(42)}+`)).toBe(false);
    expect(isValidChallenge(`${'A'.repeat(42)}/`)).toBe(false);
  });
});
