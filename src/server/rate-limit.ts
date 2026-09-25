/**
 * Fixed-window rate limiting, counted in the database.
 *
 * The arithmetic lives in `hit_rate_limit` (migration 0002) for the same
 * reason the order sequence does: an upsert that returns the new count cannot
 * race, whereas read-then-write from the application can and does under
 * exactly the load a limiter exists to handle.
 *
 * In the database rather than in memory because a limiter in process memory
 * counts per instance. Two instances behind a load balancer would each allow
 * the full quota, and a deploy would reset every counter — which is precisely
 * the moment somebody grinding a login form gets a free run.
 *
 * Fixed windows, not sliding: an attacker can burst at a window boundary and
 * get up to 2× the quota in quick succession. That is a known and accepted
 * property. The alternative costs a row per request instead of a row per
 * window, and 2× a small number is still a small number.
 */

import { queryOne } from '@/lib/db';

export interface RateLimit {
  /** Requests permitted per window. */
  limit: number;
  /** Window length in seconds. */
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Attempts used in the current window, including this one. */
  count: number;
  remaining: number;
}

/**
 * Count one attempt against a bucket and say whether it is allowed.
 *
 * `identifier` is whatever the bucket is keyed by — an IP, an email, a user
 * id. Callers that limit on two axes call this twice with two buckets, because
 * limiting on email alone lets one attacker lock out a known customer, and
 * limiting on IP alone lets a botnet spread a single account's attempts.
 */
export async function hitRateLimit(
  bucket: string,
  identifier: string,
  { limit, windowSeconds }: RateLimit,
): Promise<RateLimitResult> {
  const row = await queryOne<{ hit_rate_limit: number }>(
    `SELECT hit_rate_limit($1, $2, $3) AS hit_rate_limit`,
    [bucket, identifier.slice(0, 255), windowSeconds],
  );
  const count = row.hit_rate_limit;
  return { allowed: count <= limit, count, remaining: Math.max(0, limit - count) };
}
