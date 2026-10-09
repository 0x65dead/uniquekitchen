/**
 * Session resolution — server only.
 *
 * The cookie carries an opaque random token. Everything about who the caller is
 * comes from the database row that token hashes to, so a forged or edited cookie
 * resolves to no session rather than to a different user.
 *
 * Role checks live here and are called by every protected route and server
 * action. Hiding a link in the UI is presentation; this is the authorisation.
 */

import { cookies, headers } from 'next/headers';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';

import { query, queryMaybe } from '@/lib/db';
import { SESSION_COOKIE, hashSessionToken, issueSessionToken, sessionTtlMs } from './auth';

export type Role = 'CUSTOMER' | 'STAFF' | 'ADMIN';

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: Role;
  emailVerifiedAt: Date | null;
}

export interface ActiveSession {
  sessionId: string;
  user: SessionUser;
  expiresAt: Date;
}

/** Cookie holding the guest cart id, for shoppers who have not signed in. */
export const GUEST_CART_COOKIE = 'uk_cart';
const GUEST_CART_TTL_DAYS = 30;

export class AuthorizationError extends Error {
  readonly status: number;

  constructor(message: string, status = 403) {
    super(message);
    this.name = 'AuthorizationError';
    this.status = status;
  }
}

/**
 * The signed-in session, or null.
 *
 * Expiry and revocation are checked in SQL rather than in JavaScript, so a clock
 * skew between app and database cannot extend a session, and a revoked session
 * stops working immediately rather than at the next deploy.
 */
export async function currentSession(): Promise<ActiveSession | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return sessionFromToken(token);
}

export async function sessionFromToken(token: string): Promise<ActiveSession | null> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 400) return null;

  const row = await queryMaybe<{
    session_id: string;
    expires_at: Date;
    id: string;
    email: string;
    full_name: string;
    phone: string | null;
    role: Role;
    email_verified_at: Date | null;
  }>(
    `SELECT s.id AS session_id, s.expires_at,
            u.id, u.email::text AS email, u.full_name, u.phone, u.role, u.email_verified_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND u.is_active`,
    [hashSessionToken(token)],
  );

  if (!row) return null;

  return {
    sessionId: row.session_id,
    expiresAt: row.expires_at,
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

export async function currentUser(): Promise<SessionUser | null> {
  return (await currentSession())?.user ?? null;
}

/** Throws 401 when there is no session. For routes that require an account. */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new AuthorizationError('Sign in to continue', 401);
  return user;
}

/**
 * Throws for anyone who is not staff.
 *
 * Every admin route calls this. It returns 404 rather than 403 for a signed-in
 * customer, so the existence of the admin surface is not confirmed to someone
 * probing for it — but a caller with no session at all still gets 401, because
 * telling them to sign in is the honest and useful response.
 */
export async function requireStaff(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new AuthorizationError('Sign in to continue', 401);
  if (user.role !== 'STAFF' && user.role !== 'ADMIN') {
    throw new AuthorizationError('Not found', 404);
  }
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireStaff();
  if (user.role !== 'ADMIN') {
    throw new AuthorizationError('This action needs an administrator account', 403);
  }
  return user;
}

export function isStaff(user: SessionUser | null): boolean {
  return user !== null && (user.role === 'STAFF' || user.role === 'ADMIN');
}

/* ---------------------------------------------------------------- writing -- */

export interface ClientContext {
  ipAddress: string | null;
  userAgent: string | null;
}

/**
 * Caller IP and user agent, for the session record and for rate limiting.
 *
 * x-forwarded-for is only meaningful behind a proxy that sets it; the leftmost
 * entry is taken and validated as an address, so a spoofed header cannot inject
 * arbitrary text into an inet column or a rate-limit key.
 */
export async function clientContext(): Promise<ClientContext> {
  const store = await headers();
  const forwarded = store.get('x-forwarded-for');
  // Proxies commonly append their observed peer address to X-Forwarded-For.
  // A client-supplied prefix must not be treated as the caller address: doing
  // so lets an attacker choose a new valid-looking IP for each request and
  // bypass IP-based limits. Walk from the nearest hop back toward the caller,
  // selecting the rightmost syntactically valid address. Deployments must keep
  // the Node origin private and configure the edge proxy to overwrite or append
  // the real peer address; arbitrary forwarding headers are not authoritative
  // when the application is directly exposed to the internet.
  const forwardedAddresses = forwarded?.split(',').map((value) => value.trim()) ?? [];
  const candidate =
    [...forwardedAddresses].reverse().find(isIpAddress) ??
    store.get('x-real-ip')?.trim() ??
    null;

  return {
    ipAddress: candidate && isIpAddress(candidate) ? candidate : null,
    userAgent: store.get('user-agent')?.slice(0, 400) ?? null,
  };
}

function isIpAddress(value: string): boolean {
  return isIP(value) !== 0;
}

/** Create a session row and set the cookie. Returns the raw token's expiry. */
export async function startSession(
  userId: string,
  role: Role,
  context: ClientContext,
  secure: boolean,
): Promise<Date> {
  const issued = issueSessionToken(sessionTtlMs(role));

  await query(
    `INSERT INTO sessions (user_id, token_hash, user_agent, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, issued.tokenHash, context.userAgent, context.ipAddress, issued.expiresAt],
  );

  const store = await cookies();
  store.set(SESSION_COOKIE, issued.token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    expires: issued.expiresAt,
  });

  return issued.expiresAt;
}

/** Revoke the current session and clear the cookie. Idempotent. */
export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await query(
      `UPDATE sessions SET revoked_at = now()
        WHERE token_hash = $1 AND revoked_at IS NULL`,
      [hashSessionToken(token)],
    );
  }
  store.delete(SESSION_COOKIE);
}

/** Revoke every session for a user — used on password change. */
export async function revokeAllSessions(userId: string, exceptSessionId?: string): Promise<void> {
  await query(
    `UPDATE sessions SET revoked_at = now()
      WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id <> $2::uuid)`,
    [userId, exceptSessionId ?? null],
  );
}

/**
 * Touch last_seen_at, at most once a minute.
 *
 * The guard is in SQL so a burst of requests from one page load does not turn
 * into a burst of writes to the same row.
 */
export async function touchSession(sessionId: string): Promise<void> {
  try {
    await query(
      `UPDATE sessions SET last_seen_at = now()
        WHERE id = $1 AND last_seen_at < now() - interval '1 minute'`,
      [sessionId],
    );
  } catch (error) {
    // A failed heartbeat must never break a page render.
    console.error('[session] touch failed', (error as Error).message);
  }
}

/* -------------------------------------------------------------- cart owner -- */

/**
 * Who owns the current cart.
 *
 * A signed-in customer owns theirs by user id. A guest owns theirs by an opaque
 * random token in a cookie, stored in carts.session_id — deliberately not the
 * cart's primary key, so the identifier in the cookie is not a database id.
 *
 * Cart routes must never accept a cart id from the request body: doing so would
 * let anyone read or edit any cart.
 */
export type CartOwner =
  | { kind: 'user'; userId: string }
  | { kind: 'guest'; cartToken: string | null };

export async function cartOwner(): Promise<CartOwner> {
  const user = await currentUser();
  if (user) return { kind: 'user', userId: user.id };
  const store = await cookies();
  const token = store.get(GUEST_CART_COOKIE)?.value ?? null;
  return { kind: 'guest', cartToken: isUuid(token) ? token : null };
}

/** Mint a guest cart token. A v4 UUID: 122 bits of entropy, unguessable. */
export function newGuestCartToken(): string {
  return randomUUID();
}

export async function setGuestCartCookie(token: string, secure: boolean): Promise<void> {
  const store = await cookies();
  store.set(GUEST_CART_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    expires: new Date(Date.now() + GUEST_CART_TTL_DAYS * 24 * 3600 * 1000),
  });
}

export async function clearGuestCartCookie(): Promise<void> {
  const store = await cookies();
  store.delete(GUEST_CART_COOKIE);
}

function isUuid(value: string | null): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

/**
 * A stable key identifying the actor, for idempotency scoping and rate limits.
 * Distinct namespaces so a guest cart id can never collide with a user id.
 */
export function ownerKey(owner: CartOwner): string {
  return owner.kind === 'user' ? `user:${owner.userId}` : `guest:${owner.cartToken ?? 'none'}`;
}

/**
 * Purge historical session rows in bounded batches.
 *
 * Session cookies are opaque, and current-session resolution already rejects
 * expired or revoked rows. Keep 90 days of history for incident review, then
 * remove inactive rows so repeated logins and device revocations cannot grow
 * the session table indefinitely.
 */
export async function pruneExpiredSessions(): Promise<number> {
  const rows = await query<{ id: string }>(
    `WITH expired AS (
       SELECT id
         FROM sessions
        WHERE (revoked_at IS NOT NULL AND revoked_at < now() - interval '90 days')
           OR expires_at < now() - interval '90 days'
        ORDER BY created_at ASC
        LIMIT 5000
        FOR UPDATE SKIP LOCKED
     )
     DELETE FROM sessions AS session
      USING expired
      WHERE session.id = expired.id
     RETURNING session.id`,
  );
  return rows.length;
}
