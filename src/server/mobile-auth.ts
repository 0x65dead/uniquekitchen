import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

import { query, queryMaybe } from '@/lib/db';
import { safeGoogleReturnPath } from '@/lib/google-oauth-state';
import type { Role } from '@/server/session';

/**
 * The browser-to-app session handoff.
 *
 * Why this exists: Google rejects OAuth in an embedded WebView, so the Android
 * app runs the consent flow in a Custom Tab. That is the system browser, with
 * its own cookie jar, so the session the flow creates belongs to the browser
 * and not to the app. Without a handoff a customer completes Google sign-in and
 * returns to an app that is still signed out.
 *
 * The design is PKCE's, for the same reason PKCE exists. The app invents a
 * random `verifier`, keeps it, and sends only `challenge = SHA-256(verifier)`
 * at the start of the flow. The token that comes back through a private URI
 * scheme is therefore useless on its own: a hostile app that registered the
 * same scheme can read the token but cannot produce the verifier it is bound
 * to. Nothing here trusts the channel the token travelled over.
 */

/**
 * Ninety seconds.
 *
 * The window only has to cover one tap and one app launch. Long-lived sign-in
 * tokens are the thing being avoided, and a customer who takes longer can press
 * the button again.
 */
const HANDOFF_TTL_MS = 90_000;

/** base64url of 32 random bytes: 256 bits, URL-safe. */
function newToken(): string {
  return randomBytes(32).toString('base64url');
}

function sha256Base64Url(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

/** A challenge is only ever a base64url SHA-256 digest: 43 characters. */
export function isValidChallenge(value: string | null): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export interface IssuedHandoff {
  token: string;
  expiresAt: Date;
}

/**
 * Record a handoff for a user who is already authenticated in the browser.
 *
 * Called from the return route, which reaches it only after the existing Google
 * callback has established a real session. This function does not authenticate
 * anybody; it records permission to continue an existing session elsewhere.
 */
export async function issueHandoff(
  userId: string,
  challenge: string,
  nextPath: string,
): Promise<IssuedHandoff> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + HANDOFF_TTL_MS);

  await query(
    `INSERT INTO mobile_auth_handoffs (id, user_id, token_hash, challenge, next_path, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      randomUUID(),
      userId,
      sha256Base64Url(token),
      challenge,
      // Normalised on the way in as well as the way out. A path that cannot
      // escape the origin is worth enforcing at both ends of a two-request flow.
      safeGoogleReturnPath(nextPath),
      expiresAt,
    ],
  );

  return { token, expiresAt };
}

export interface ClaimedHandoff {
  userId: string;
  role: Role;
  nextPath: string;
}

/**
 * Spend a handoff token, or return null.
 *
 * Every failure returns the same null: an unknown token, an expired one, one
 * already spent, and a correct token with the wrong verifier are
 * indistinguishable to the caller. A claim endpoint that said which of those
 * had happened would be an oracle for guessing the other half.
 */
export async function claimHandoff(
  token: string,
  verifier: string,
): Promise<ClaimedHandoff | null> {
  if (!token || !verifier) return null;

  const row = await queryMaybe<{
    id: string;
    user_id: string;
    challenge: string;
    next_path: string;
    role: Role;
  }>(
    `SELECT h.id, h.user_id, h.challenge, h.next_path, u.role
       FROM mobile_auth_handoffs h
       JOIN users u ON u.id = h.user_id
      WHERE h.token_hash = $1
        AND h.used_at IS NULL
        AND h.expires_at > now()`,
    [sha256Base64Url(token)],
  );
  if (!row) return null;

  // Constant-time, because this comparison is the whole security of the
  // channel the token arrived on.
  const expected = Buffer.from(row.challenge);
  const actual = Buffer.from(sha256Base64Url(verifier));
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;

  // Single-use, enforced by the database rather than by this process. Two
  // simultaneous claims both pass the SELECT above; only one updates a row
  // where used_at is still NULL.
  const spent = await queryMaybe<{ id: string }>(
    `UPDATE mobile_auth_handoffs
        SET used_at = now()
      WHERE id = $1 AND used_at IS NULL
      RETURNING id`,
    [row.id],
  );
  if (!spent) return null;

  return {
    userId: row.user_id,
    role: row.role,
    nextPath: safeGoogleReturnPath(row.next_path),
  };
}

/** Delete spent and expired rows. Called by the maintenance sweep. */
export async function pruneExpiredHandoffs(): Promise<number> {
  // RETURNING, because query() hands back rows rather than a result object.
  const deleted = await query<{ id: string }>(
    `DELETE FROM mobile_auth_handoffs
      WHERE expires_at < now() - interval '1 day'
         OR used_at < now() - interval '1 day'
      RETURNING id`,
  );
  return deleted.length;
}
