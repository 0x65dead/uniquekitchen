/**
 * Sign-in.
 *
 * This is the front door to the admin surface, so the properties asserted here
 * are the ones an attacker probes for, not the ones a user notices:
 *
 *   - every failure gives the same answer, so the form is not an oracle for
 *     which email addresses have accounts;
 *   - the rate limiter rejects a *correct* password once the window is spent,
 *     because a limiter that lets the right guess through is decorative;
 *   - nothing that fails leaves a session row behind.
 *
 * The mock is at `next/headers` and nowhere above it. `clientContext`,
 * `startSession`, the scrypt comparison and the SQL limiter are all the real
 * ones — the framework's request-scoped storage is simply not present outside a
 * request, and stubbing it is the only way to call this module at all.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const cookieJar = new Map<string, { value: string; options: unknown }>();
let requestHeaders = new Map<string, string>();

vi.mock('next/headers', () => ({
  headers: async () => ({
    get: (name: string) => requestHeaders.get(name.toLowerCase()) ?? null,
  }),
  cookies: async () => ({
    get: (name: string) => {
      const entry = cookieJar.get(name);
      return entry === undefined ? undefined : { name, value: entry.value };
    },
    set: (name: string, value: string, options: unknown) => {
      cookieJar.set(name, { value, options });
    },
    delete: (name: string) => {
      cookieJar.delete(name);
    },
  }),
}));

const { query, queryMaybe } = await import('@/lib/db');
const { hashPassword, SESSION_COOKIE } = await import('@/server/auth');
const { signIn } = await import('@/server/signin');

const PREFIX = 'zztest-signin';
const PASSWORD = 'Correct-Horse-Battery-9';
const OTHER = 'wrong-password-entirely';

/** Distinct per test, because the per-email limiter has a fifteen-minute memory. */
let counter = 0;
function freshEmail(label: string): string {
  counter += 1;
  return `${PREFIX}-${label}-${counter}@example.test`;
}

async function makeUser(
  email: string,
  overrides: { active?: boolean; password?: string | null; role?: string } = {},
): Promise<string> {
  const hash = overrides.password === null ? null : await hashPassword(overrides.password ?? PASSWORD);
  const row = await queryMaybe<{ id: string }>(
    `INSERT INTO users (email, full_name, password_hash, role, is_active)
     VALUES ($1, $2, $3, $4::user_role, $5) RETURNING id`,
    [email, `ZZTEST Signin ${email}`, hash, overrides.role ?? 'CUSTOMER', overrides.active ?? true],
  );
  if (row === null) throw new Error('user insert returned nothing');
  return row.id;
}

async function sessionCount(userId: string): Promise<number> {
  const row = await queryMaybe<{ n: string }>(
    `SELECT count(*)::text AS n FROM sessions WHERE user_id = $1`,
    [userId],
  );
  return Number(row?.n ?? '0');
}

beforeAll(async () => {
  await query(`DELETE FROM users WHERE email LIKE $1`, [`${PREFIX}%`]);
});

beforeEach(() => {
  cookieJar.clear();
  requestHeaders = new Map([
    ['x-forwarded-for', '203.0.113.7'],
    ['user-agent', 'ZZTEST signin suite'],
  ]);
});

afterEach(async () => {
  // The limiter is real and its rows are shared state. Left behind, they would
  // make whichever test ran next fail for a reason that has nothing to do with
  // what it is testing.
  await query(`DELETE FROM rate_limits WHERE identifier LIKE $1 OR identifier = $2`, [
    `${PREFIX}%`,
    '203.0.113.7',
  ]);
});

afterAll(async () => {
  await query(`DELETE FROM users WHERE email LIKE $1`, [`${PREFIX}%`]);
  await query(`DELETE FROM rate_limits WHERE identifier LIKE $1 OR identifier = $2`, [
    `${PREFIX}%`,
    '203.0.113.7',
  ]);
});

describe('signIn — success', () => {
  it('accepts the right password, sets the session cookie and records the session', async () => {
    const email = freshEmail('ok');
    const id = await makeUser(email, { role: 'STAFF' });

    const result = await signIn({ email, password: PASSWORD, secure: true });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.user.id).toBe(id);
    expect(result.user.role).toBe('STAFF');
    expect(result.expiresAt.getTime()).toBeGreaterThan(Date.now());

    // The cookie is the credential; without it a "successful" sign-in signs
    // nobody in.
    const cookie = cookieJar.get(SESSION_COOKIE);
    expect(cookie?.value).toBeTruthy();
    expect(cookie?.options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax' });

    expect(await sessionCount(id)).toBe(1);
  });

  it('ignores surrounding space and letter case in the email', async () => {
    const email = freshEmail('case');
    await makeUser(email);

    const result = await signIn({
      email: `  ${email.toUpperCase()}  `,
      password: PASSWORD,
      secure: false,
    });

    expect(result.ok).toBe(true);
  });

  it('records the caller address and agent against the session', async () => {
    const email = freshEmail('context');
    const id = await makeUser(email);

    await signIn({ email, password: PASSWORD, secure: true });

    const row = await queryMaybe<{ ip_address: string | null; user_agent: string | null }>(
      `SELECT host(ip_address) AS ip_address, user_agent FROM sessions WHERE user_id = $1`,
      [id],
    );
    expect(row?.ip_address).toBe('203.0.113.7');
    expect(row?.user_agent).toBe('ZZTEST signin suite');
  });
});

describe('signIn — one answer for every failure', () => {
  it('gives an unknown email the same answer as a wrong password', async () => {
    const known = freshEmail('known');
    await makeUser(known);

    const wrongPassword = await signIn({ email: known, password: OTHER, secure: true });
    const unknownEmail = await signIn({
      email: freshEmail('never-registered'),
      password: PASSWORD,
      secure: true,
    });

    expect(wrongPassword).toEqual(unknownEmail);
    expect(wrongPassword.ok).toBe(false);
    if (wrongPassword.ok) return;
    expect(wrongPassword.reason).toBe('invalid');
  });

  it('gives a deactivated account the same answer, even with the right password', async () => {
    const email = freshEmail('disabled');
    const id = await makeUser(email, { active: false });

    const result = await signIn({ email, password: PASSWORD, secure: true });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid');
    expect(result.message).toBe('That email and password do not match an account.');

    // The password was correct. Nothing may have been issued regardless.
    expect(cookieJar.has(SESSION_COOKIE)).toBe(false);
    expect(await sessionCount(id)).toBe(0);
  });

  it('gives an account with no password the same answer', async () => {
    const email = freshEmail('oauth-only');
    const id = await makeUser(email, { password: null });

    const result = await signIn({ email, password: PASSWORD, secure: true });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid');
    expect(await sessionCount(id)).toBe(0);
  });

  it('rejects an empty password', async () => {
    const email = freshEmail('empty');
    const id = await makeUser(email);

    const result = await signIn({ email, password: '', secure: true });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid');
    expect(await sessionCount(id)).toBe(0);
  });

  it('issues no session on a wrong password', async () => {
    const email = freshEmail('nosession');
    const id = await makeUser(email);

    await signIn({ email, password: OTHER, secure: true });

    expect(cookieJar.has(SESSION_COOKIE)).toBe(false);
    expect(await sessionCount(id)).toBe(0);
  });
});

describe('signIn — rate limiting', () => {
  it('locks one email out after five attempts and refuses the correct password', async () => {
    const email = freshEmail('brute');
    const id = await makeUser(email);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const result = await signIn({ email, password: OTHER, secure: true });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe('invalid');
    }

    // The sixth attempt is the right password. It must still be refused —
    // otherwise the limiter costs an attacker five guesses and nothing more.
    const sixth = await signIn({ email, password: PASSWORD, secure: true });
    expect(sixth.ok).toBe(false);
    if (sixth.ok) return;
    expect(sixth.reason).toBe('rate-limited');
    expect(await sessionCount(id)).toBe(0);
  });

  it('locks one address out across many different emails', async () => {
    // Thirty attempts land on the IP bucket's limit. Each uses a different
    // email, so no per-email bucket is anywhere near its own five.
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await signIn({ email: freshEmail(`spray-${attempt}`), password: OTHER, secure: true });
    }

    const victim = freshEmail('spray-victim');
    const id = await makeUser(victim);
    const result = await signIn({ email: victim, password: PASSWORD, secure: true });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('rate-limited');
    expect(await sessionCount(id)).toBe(0);
  });

  it('does not let one email exhaust another email’s allowance', async () => {
    const attacked = freshEmail('target');
    const bystander = freshEmail('bystander');
    await makeUser(attacked);
    const bystanderId = await makeUser(bystander);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await signIn({ email: attacked, password: OTHER, secure: true });
    }

    // A lockout is a window on one bucket, not a flag on the account — and
    // certainly not something one address can inflict on another.
    const result = await signIn({ email: bystander, password: PASSWORD, secure: true });
    expect(result.ok).toBe(true);
    expect(await sessionCount(bystanderId)).toBe(1);
  });
});
