/**
 * Signing in.
 *
 * `startSession` has existed since the session module was written; nothing
 * ever called it. This is the one place that does, which makes it the one
 * place where a password is checked against a stored hash, and it is written
 * accordingly.
 *
 * ── One answer for every failure ──────────────────────────────────────────
 *
 * Wrong password, no such account, deactivated account and an account with no
 * password set all return the identical message. Distinguishing them turns the
 * form into an oracle: "no such account" confirms which email addresses are
 * customers, which is both a privacy leak and the first step of a credential
 * stuffing run. The staff member who genuinely mistyped their address is mildly
 * inconvenienced; that is the trade, and it is the standard one.
 *
 * ── And the same amount of time ───────────────────────────────────────────
 *
 * A missing user would otherwise return in a fraction of the time a real one
 * takes, because scrypt is deliberately slow and skipping it is deliberately
 * fast. That difference is measurable over the network, so an unknown email is
 * verified against a throwaway hash generated once per process. The comparison
 * always fails; the point is only that it costs what a real one costs.
 *
 * ── Limits on two axes ────────────────────────────────────────────────────
 *
 * Per email, so one account cannot be ground through a dictionary. Per IP, so
 * one host cannot spread attempts thinly across many accounts. Either alone is
 * trivially worked around; the email bucket is also why a lockout is a window
 * and not a flag — a flag would let anyone lock a known customer out at will.
 */

import { randomUUID } from 'node:crypto';

import { query, queryMaybe } from '@/lib/db';
import { cookies } from 'next/headers';
import { mergeGuestCart } from './cart';
import { hashPassword, needsRehash, verifyPassword } from './auth';
import { hitRateLimit } from './rate-limit';
import { clientContext, startSession, type Role, type SessionUser } from './session';

/** Five tries per email per fifteen minutes. */
const PER_EMAIL = { limit: 5, windowSeconds: 900 };
/** Looser, because an office or a phone network shares one address. */
const PER_IP = { limit: 30, windowSeconds: 900 };

export type SignInResult =
  | { ok: true; user: SessionUser; expiresAt: Date }
  | { ok: false; reason: 'invalid' | 'rate-limited'; message: string };

const REJECTED: SignInResult = {
  ok: false,
  reason: 'invalid',
  message: 'That email and password do not match an account.',
};

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: Role;
  is_active: boolean;
  email_verified_at: Date | null;
  password_hash: string | null;
}

/**
 * A hash to verify against when the account does not exist.
 *
 * Generated once per process from a random value, so it is a real scrypt hash
 * costing real scrypt time, and is not a credential — nothing knows the input
 * and nothing can sign in with it.
 */
let decoyHash: Promise<string> | null = null;
function decoy(): Promise<string> {
  decoyHash ??= hashPassword(randomUUID());
  return decoyHash;
}

export interface SignInInput {
  email: string;
  password: string;
  /** Whether to mark the session cookie Secure. False only on a dev server. */
  secure: boolean;
}

export async function signIn(input: SignInInput): Promise<SignInResult> {
  const email = input.email.trim().toLowerCase();
  const context = await clientContext();
  const guestCartToken = (await cookies()).get('uk_cart')?.value ?? null;

  if (email === '' || input.password === '') return REJECTED;

  const ip = context.ipAddress ?? 'unknown';
  const [byEmail, byIp] = await Promise.all([
    hitRateLimit('login', email, PER_EMAIL),
    hitRateLimit('login-ip', ip, PER_IP),
  ]);

  if (!byEmail.allowed || !byIp.allowed) {
    return {
      ok: false,
      reason: 'rate-limited',
      message:
        'Too many sign-in attempts. Wait fifteen minutes and try again, or reset your password.',
    };
  }

  const row = await queryMaybe<UserRow>(
    `SELECT id, email, full_name, phone, role, is_active, email_verified_at, password_hash
       FROM users WHERE email = $1`,
    [email],
  );

  // No account, or an account that has only ever signed in with OAuth. Both
  // still pay for a hash comparison — see the note at the top of this file.
  if (row === null || row.password_hash === null) {
    await verifyPassword(input.password, await decoy());
    return REJECTED;
  }

  const correct = await verifyPassword(input.password, row.password_hash);
  if (!correct) return REJECTED;

  // Checked after the password, not before. Answering "this account is
  // disabled" to anyone who asks would confirm the address exists.
  if (!row.is_active) return REJECTED;

  // The password was right, so we hold the plaintext and can upgrade a hash
  // written under weaker parameters. The only moment this is ever possible.
  if (needsRehash(row.password_hash)) {
    await query(`UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2`, [
      await hashPassword(input.password),
      row.id,
    ]);
  }

  const expiresAt = await startSession(row.id, row.role, context, input.secure);
  await mergeGuestCart(row.id, guestCartToken);

  return {
    ok: true,
    expiresAt,
    user: {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      phone: row.phone,
      role: row.role,
      emailVerifiedAt: row.email_verified_at,
    },
  };
}
