/**
 * Send whatever is sitting in the notification queue.
 *
 * The drain itself lives in `src/server/notifications.ts`; this is the entry
 * point for a system cron:
 *
 *     0,5,10,15,20,25,30,35,40,45,50,55 * * * *  cd /srv/uniquekitchen && npm run task:send-emails
 *
 * Every five minutes is comfortable. Most messages will already have gone out
 * through the `after()` hook on the request that queued them; this catches the
 * ones that did not — a relay that was briefly down, a deployment that had no
 * SMTP host configured yet, an invocation that was killed mid-drain.
 *
 * Exits non-zero on failure so cron's mailer and any supervisor notice.
 */

import { closePool } from '../src/lib/db.ts';
import { deliverPending } from '../src/server/notifications.ts';

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set. See docs/ENVIRONMENT.md.');
    process.exitCode = 1;
    return;
  }

  const started = Date.now();
  const result = await deliverPending(100);
  const ms = Date.now() - started;

  if (!result.configured) {
    // Not an error. A deployment that has not been given a mail relay yet is a
    // normal state, and the queue is holding the messages rather than losing
    // them. Said out loud so it is not mistaken for "nothing to send".
    console.log('no SMTP host configured — queued messages were left untouched');
    return;
  }

  console.log(
    `email drain: claimed ${result.claimed}, sent ${result.sent}, ` +
      `failed ${result.failed}, abandoned ${result.abandoned} (${ms}ms)`,
  );

  if (result.abandoned > 0) {
    // These are dead letters. They have used every attempt and no future run
    // will pick them up, so this line is the last automatic mention they get.
    console.error(
      `${result.abandoned} message(s) exhausted all retries and need attention: ` +
        "SELECT template, recipient, attempts, error FROM notifications " +
        "WHERE status = 'FAILED' AND attempts >= 6;",
    );
  }

  if (result.failed > 0) {
    // Non-zero so a supervisor notices. A failure under the attempt cap is
    // retried by the next run; one at the cap is not, and the line above says
    // which happened.
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error('email drain failed:', error);
  process.exitCode = 1;
} finally {
  await closePool();
}
