/**
 * Whether the platform's backing services are configured — and what to render
 * when they are not.
 *
 * A storefront has three genuinely different states, and collapsing them is how
 * a product ends up lying to its own operator:
 *
 *   1. configured and working — render the data;
 *   2. not configured yet — render an honest setup notice. A fresh checkout of
 *      this repository with no `DATABASE_URL` is a normal state during
 *      deployment, and it must not look like a crash;
 *   3. configured but failing — throw. An outage has to reach the error
 *      boundary and the logs. Dressing a dead database up as "no products
 *      found" hides a production incident behind an empty grid.
 *
 * Only state 2 is caught here. That distinction is the whole point of the
 * module.
 */

import { ConfigError, databaseUrl } from '@/lib/config';

/** True when `DATABASE_URL` is present. Says nothing about reachability. */
export function isDatabaseConfigured(): boolean {
  try {
    databaseUrl();
    return true;
  } catch (error) {
    if (error instanceof ConfigError) return false;
    throw error;
  }
}

/**
 * Run a storefront read, or fall back when the database is not configured.
 *
 * The fallback is used *only* for the unconfigured case. A configured database
 * that refuses connections propagates, because a 500 with a stack trace in the
 * server log is the correct response to an outage and an empty page is not.
 */
export async function readCatalogue<T>(fallback: T, read: () => Promise<T>): Promise<T> {
  if (!isDatabaseConfigured()) return fallback;
  return read();
}
