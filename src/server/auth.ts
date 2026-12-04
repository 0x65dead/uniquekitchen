/**
 * Password hashing and session tokens.
 *
 * Password hashing uses Node's built-in scrypt — a memory-hard KDF that needs
 * no native dependency and no build step, which keeps deployment simple and
 * removes a class of install failure. Parameters are stored inside the hash
 * string so they can be raised later without invalidating existing passwords.
 *
 * Session tokens are random 256-bit values. Only their SHA-256 hash reaches
 * the database, so a database leak does not hand an attacker live sessions.
 */

import {
  type ScryptOptions,
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';

/**
 * `crypto.scrypt` with an options object, as a promise.
 *
 * Hand-wrapped rather than `promisify`d. TypeScript resolves `promisify`
 * against scrypt's four-argument overload — (password, salt, keylen, callback) —
 * so the five-argument form that carries N, r and p is a type error, even though
 * it is the form that actually runs. Wrapping it here types every parameter and
 * removes the `as Buffer` cast a promisified call needed, so the work factor is
 * checked by the compiler rather than asserted past it.
 */
function scrypt(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, options, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

/**
 * N=2^15, r=8, p=1 — roughly 32 MB and ~80ms per hash on a small server.
 * High enough to be expensive to attack, low enough that a login does not
 * block the event loop noticeably. `maxmem` must be raised above the default
 * 32 MB or Node refuses N=32768.
 */
const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1, keylen: 64, maxmem: 96 * 1024 * 1024 } as const;
const SALT_BYTES = 16;

export const SESSION_COOKIE = 'uk_session';
export const SESSION_TTL_DAYS = 30;
/** Admin and staff sessions expire sooner — a shared office machine is common. */
export const STAFF_SESSION_TTL_HOURS = 12;

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

/** Produce `scrypt$N$r$p$salt$hash`, all base64url. */
export async function hashPassword(password: string): Promise<string> {
  assertPasswordShape(password);
  const salt = randomBytes(SALT_BYTES);
  const derived = await scrypt(password.normalize('NFKC'), salt, SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
    maxmem: SCRYPT_PARAMS.maxmem,
  });

  return [
    'scrypt',
    SCRYPT_PARAMS.N,
    SCRYPT_PARAMS.r,
    SCRYPT_PARAMS.p,
    salt.toString('base64url'),
    derived.toString('base64url'),
  ].join('$');
}

/**
 * Verify a password against a stored hash, in constant time.
 *
 * Returns false rather than throwing for a malformed stored value, so a
 * corrupt row cannot be distinguished from a wrong password by timing or by
 * error shape.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;

  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  // Refuse absurd parameters from a tampered row rather than letting them
  // allocate gigabytes.
  if (N > 1 << 20 || r > 32 || p > 16) return false;

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4]!, 'base64url');
    expected = Buffer.from(parts[5]!, 'base64url');
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;

  try {
    const derived = await scrypt(password.normalize('NFKC'), salt, expected.length, {
      N,
      r,
      p,
      maxmem: SCRYPT_PARAMS.maxmem,
    });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Whether a stored hash was made with weaker parameters than we now use, so
 * the caller can transparently re-hash on next successful login.
 */
export function needsRehash(stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return true;
  return Number(parts[1]) < SCRYPT_PARAMS.N;
}

export interface PasswordProblem {
  code: 'TOO_SHORT' | 'TOO_LONG' | 'TOO_COMMON';
  message: string;
}

/**
 * Length-first policy. Composition rules (one uppercase, one symbol) push
 * people toward "Password1!" without adding real entropy, so we ask for length
 * and screen the handful of passwords that show up in every breach list.
 */
export function checkPasswordStrength(password: string): PasswordProblem | null {
  const value = password.normalize('NFKC');
  if (value.length < 10) {
    return { code: 'TOO_SHORT', message: 'Use at least 10 characters.' };
  }
  if (value.length > 200) {
    return { code: 'TOO_LONG', message: 'That password is too long.' };
  }
  if (COMMON_PASSWORDS.has(value.toLowerCase())) {
    return { code: 'TOO_COMMON', message: 'That password is too easy to guess.' };
  }
  return null;
}

function assertPasswordShape(password: string): void {
  if (typeof password !== 'string' || password.length === 0) {
    throw new AuthError('password must be a non-empty string');
  }
  // scrypt has no 72-byte truncation like bcrypt, but an unbounded password is
  // a cheap denial-of-service vector.
  if (Buffer.byteLength(password, 'utf8') > 1024) {
    throw new AuthError('password is too long');
  }
}

const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  'passw0rd123',
  '1234567890',
  '12345678901',
  'qwertyuiop',
  'qwerty12345',
  'iloveyou123',
  'admin12345',
  'administrator',
  'letmein123',
  'welcome123',
  'nigeria123',
  'uniquekitchen',
]);

/* ------------------------------------------------------------ sessions -- */

export interface IssuedSession {
  /** Goes in the cookie. Never stored. */
  token: string;
  /** Stored in sessions.token_hash. */
  tokenHash: string;
  expiresAt: Date;
}

export function issueSessionToken(ttlMs: number): IssuedSession {
  const token = `${randomUUID()}.${randomBytes(32).toString('base64url')}`;
  return {
    token,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + ttlMs),
  };
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

export function sessionTtlMs(role: 'CUSTOMER' | 'STAFF' | 'ADMIN'): number {
  return role === 'CUSTOMER'
    ? SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
    : STAFF_SESSION_TTL_HOURS * 60 * 60 * 1000;
}

/** Single-use token for password reset / email verification. */
export function issueAuthToken(ttlMinutes: number): IssuedSession {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + ttlMinutes * 60 * 1000),
  };
}

/**
 * Cookie attributes. `sameSite: 'lax'` rather than 'strict' because customers
 * return from Paystack's hosted page via a top-level redirect and must still be
 * signed in when they land on the confirmation screen.
 */
export function sessionCookieOptions(expiresAt: Date, secure: boolean) {
  return {
    httpOnly: true,
    secure,
    sameSite: 'lax' as const,
    path: '/',
    expires: expiresAt,
  };
}
