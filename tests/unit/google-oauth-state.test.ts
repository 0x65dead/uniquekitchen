import { createHmac } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  safeGoogleReturnPath,
  verifyGoogleOAuthState,
} from '@/app/api/auth/google/start/route';

beforeEach(() => {
  vi.stubEnv('SESSION_SECRET', 'oauth-state-test-secret-long-enough-for-hmac');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Google OAuth state validation', () => {
  it('accepts only the matching signed state value', () => {
    const value = 'random-nonce';
    const signature = createHmac('sha256', process.env.SESSION_SECRET!)
      .update(value)
      .digest('base64url');

    expect(verifyGoogleOAuthState(`${value}.${signature}`, `${value}.${signature}`)).toBe(true);
  });

  it('rejects tampered, truncated and extra-segment state values', () => {
    const value = 'random-nonce';
    const signature = createHmac('sha256', process.env.SESSION_SECRET!)
      .update(value)
      .digest('base64url');
    const valid = `${value}.${signature}`;

    expect(verifyGoogleOAuthState(`${value}.tampered`, valid)).toBe(false);
    expect(verifyGoogleOAuthState(value, valid)).toBe(false);
    expect(verifyGoogleOAuthState(`${valid}.extra`, valid)).toBe(false);
    expect(verifyGoogleOAuthState(valid, `${valid}.extra`)).toBe(false);
  });

  it('normalizes a local path and rejects external/protocol-relative redirects', () => {
    expect(safeGoogleReturnPath('/account/orders?from=google')).toBe('/account/orders?from=google');
    expect(safeGoogleReturnPath('//evil.example')).toBe('/account');
    expect(safeGoogleReturnPath('/\\\\evil.example')).toBe('/account');
    expect(safeGoogleReturnPath('https://evil.example')).toBe('/account');
  });
});
