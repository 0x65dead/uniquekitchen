import { createHmac, timingSafeEqual } from 'node:crypto';

import { sessionSecret } from '@/lib/config';

/**
 * The cookie that carries a mobile sign-in flow through the browser.
 *
 * It holds no secret — a challenge is a public digest and a return path is a
 * path — but it must not be *editable*, or a tampered challenge would let an
 * attacker bind a handoff to a verifier they chose. Hence the HMAC.
 *
 * Signed with the session secret, which is already required to exist and
 * already protects the session cookie; a separate key here would be another
 * thing to rotate for no additional isolation.
 */

export const MOBILE_HANDOFF_COOKIE = 'uk_mobile_handoff';

/** Ten minutes: the time a person needs to complete a Google consent screen. */
export const MOBILE_HANDOFF_TTL_SECONDS = 600;

function sign(payload: string): string {
  return createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
}

export function signMobileHandoffCookie(challenge: string, nextPath: string): string {
  const payload = `${challenge}.${Buffer.from(nextPath).toString('base64url')}`;
  return `${payload}.${sign(payload)}`;
}

export interface MobileHandoffCookie {
  challenge: string;
  nextPath: string;
}

export function verifyMobileHandoffCookie(raw: string | undefined): MobileHandoffCookie | null {
  if (!raw) return null;

  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  const [challenge, next64, signature] = parts as [string, string, string];

  const expected = Buffer.from(sign(`${challenge}.${next64}`));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;

  try {
    return { challenge, nextPath: Buffer.from(next64, 'base64url').toString('utf8') };
  } catch {
    return null;
  }
}
