/**
 * Ask Paystack about every refund we still think is open.
 *
 * The sweep lives in `src/server/refunds.ts`; this is the entry point for a
 * system cron:
 *
 *     5,15,25,35,45,55 * * * *  cd /srv/uniquekitchen && npm run task:reconcile-refunds
 *
 * Offset from the expiry sweep by five minutes so the two are not competing
 * for the same pool connections and the same provider rate limit on the hour.
 *
 * Every ten minutes is right for a different reason than the expiry sweep. A
 * refund can legitimately sit PENDING for days while Paystack processes the
 * buyer's bank details, so this is not impatience — it is the guarantee that
 * a *dropped notification* is caught within ten minutes instead of never.
 * Running it is cheap: only refunds older than the grace window are read, and
 * a refund that is genuinely still pending costs one GET and changes nothing.
 *
 * Exits non-zero on failure so cron's mailer and any supervisor notice.
 */

import { closePool } from '../src/lib/db.ts';
import { reconcilePendingRefunds } from '../src/server/refunds.ts';

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set. See docs/ENVIRONMENT.md.');
    process.exitCode = 1;
    return;
  }

  const started = Date.now();
  const result = await reconcilePendingRefunds();
  const ms = Date.now() - started;

  console.log(
    `refund sweep: checked ${result.checked}, settled ${result.settled}, ` +
      `still pending ${result.stillPending}, unresolved ${result.unresolved} (${ms}ms)`,
  );

  if (result.unresolved > 0) {
    // The one line in this script worth an operator's attention. Paystack could
    // not tell us about a refund we believe we submitted, by either key. That
    // is money in an unknown state and it does not resolve itself.
    console.error(
      `${result.unresolved} refund(s) could not be resolved with Paystack. ` +
        'Check the Paystack dashboard against the order_refund_id on each PENDING row.',
    );
    process.exitCode = 1;
  }
}

main()
  .catch((error: unknown) => {
    console.error('refund sweep failed:', error);
    process.exitCode = 1;
  })
  .finally(() => closePool());
