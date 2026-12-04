/**
 * Release the stock held by orders nobody is going to pay for.
 *
 * The sweep itself lives in `src/server/payments.ts`; this is the entry point
 * for a system cron:
 *
 *     0,10,20,30,40,50 * * * *  cd /srv/uniquekitchen && npm run task:expire-orders
 *
 * Every ten minutes is comfortable. The sweep only looks at orders already
 * older than the TTL, so running it often costs an indexed scan and changes
 * nothing; running it rarely means stock sits reserved for longer than it
 * should after the window closes.
 *
 * Exits non-zero on failure so cron's mailer and any supervisor notice.
 */

import { closePool } from '../src/lib/db.ts';
import { expireStalePayments } from '../src/server/payments.ts';
import { pruneExpiredCarts } from '../src/server/cart.ts';
import { pruneExpiredRateLimits } from '../src/server/rate-limit.ts';
import { pruneExpiredAuthTokens } from '../src/server/account.ts';
import { pruneExpiredSessions } from '../src/server/session.ts';

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set. See docs/ENVIRONMENT.md.');
    process.exitCode = 1;
    return;
  }

  const started = Date.now();
  const result = await expireStalePayments();
  const cartsPruned = await pruneExpiredCarts();
  const rateLimitsPruned = await pruneExpiredRateLimits();
  const authTokensPruned = await pruneExpiredAuthTokens();
  const sessionsPruned = await pruneExpiredSessions();
  const ms = Date.now() - started;

  console.log(
    `maintenance sweep: scanned ${result.scanned}, expired ${result.expired}, ` +
      `rescued ${result.rescued}, skipped ${result.skipped}, failed ${result.failed}, ` +
      `carts pruned ${cartsPruned}, rate-limit rows pruned ${rateLimitsPruned}, ` +
      `auth-token rows pruned ${authTokensPruned}, session rows pruned ${sessionsPruned} (${ms}ms)`,
  );

  if (result.rescued > 0) {
    // Worth saying loudly. Each one is an order whose payment notification
    // never arrived and which this sweep found by asking Paystack directly.
    console.log(
      `${result.rescued} order(s) turned out to be paid and were recorded, not expired.`,
    );
  }
}

main()
  .catch((error: unknown) => {
    console.error('expiry sweep failed:', error);
    process.exitCode = 1;
  })
  .finally(() => closePool());
