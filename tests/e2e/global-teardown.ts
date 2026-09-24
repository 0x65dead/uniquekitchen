import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { Client } from 'pg';

import { loadTestEnv } from '../support/env';

/**
 * Give back the stock this suite reserved.
 *
 * Every checkout spec places a real order, and a real order really reserves
 * stock. Nobody pays for them, so without this the suite is not repeatable:
 * each run permanently consumes a few units of the first shop product until it
 * shows as sold out and `AddToCartForm` correctly disables its own button. The
 * next run then fails on a bug that does not exist.
 *
 * Three things this deliberately does NOT do:
 *
 *   - It does not `UPDATE inventory SET reserved = 0`. That would paper over
 *     the leak rather than release it, and would also wipe reservations held by
 *     orders that have nothing to do with this suite.
 *   - It does not delete its orders. They are the evidence of what the suite
 *     did, and deleting a row is not how an abandoned order ends in production.
 *   - It does not reimplement expiry in SQL. It back-dates only its own orders
 *     past the TTL and then shells out to `npm run task:expire-orders` — the
 *     same entry point a production scheduler calls. The cleanup is therefore
 *     the real code path, so a regression in expiry surfaces here as leftover
 *     stock instead of hiding behind a test-only shortcut.
 *
 * The sweep runs as a subprocess rather than an import because Playwright's
 * transform does not apply this project's `@/*` path alias to modules under
 * `src/`, and the npm script already carries the loader hooks that do.
 */

/** Matches the buyer in `checkout.spec.ts`; these are the orders we may touch. */
const BUYER_NAME = 'Adaeze Nwosu';

const run = promisify(execFile);

export default async function globalTeardown(): Promise<void> {
  loadTestEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return;

  const client = new Client({ connectionString });
  let aged = 0;
  try {
    await client.connect();
    const { rowCount } = await client.query(
      `UPDATE orders
          SET placed_at = now() - interval '1000 hours'
        WHERE contact_name = $1
          AND payment_state IN ('PENDING', 'PROCESSING', 'AWAITING_TRANSFER')`,
      [BUYER_NAME],
    );
    aged = rowCount ?? 0;
  } finally {
    await client.end();
  }

  if (aged === 0) return;

  try {
    const { stdout } = await run('npm', ['run', '--silent', 'task:expire-orders'], {
      cwd: process.cwd(),
    });
    console.log(`[e2e teardown] aged out ${aged} abandoned order(s); ${stdout.trim()}`);
  } catch (error) {
    // Not fatal: the suite has already reported its own result. But say so
    // loudly, because the difference is stock this run has not handed back and
    // the next run is the one that will suffer for it.
    console.warn(
      `[e2e teardown] the expiry sweep failed, so ${aged} order(s) still hold stock. ` +
        `Run \`npm run task:expire-orders\` to see why.\n${String(error)}`,
    );
  }
}
