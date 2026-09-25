/**
 * Draining the email queue once a response has already gone out.
 *
 * `queueOrderEmail()` only records that a message is owed. Something has to
 * actually send it, and the two candidates are this and the scheduled task.
 * Both exist on purpose:
 *
 *   - this one makes the common case fast. A customer who places an order at
 *     2am should not wait until the next cron tick for their confirmation, and
 *     `after()` runs the drain once the response has been flushed, so the send
 *     costs them nothing.
 *
 *   - `POST /api/tasks/send-emails` is the one that is actually reliable. This
 *     hook dies with its serverless invocation and reports to nobody. It is an
 *     optimisation, never the guarantee — anything it drops stays `PENDING` or
 *     `FAILED` in the queue and goes out on the next sweep.
 *
 * Kept apart from `notifications.ts` so that module stays free of framework
 * imports and can be exercised without a request scope.
 */

import { after } from 'next/server';

import { deliverPending } from '@/server/notifications';

/**
 * Send whatever is queued, after the current response is flushed.
 *
 * Must be called from inside a request or server action — `after()` has no
 * scope to attach to otherwise. Every failure is swallowed to a log line: the
 * order committed, the payment was recorded, and a mail relay having a bad
 * minute must not turn either of those into an error the customer sees.
 */
export function drainEmailsAfterResponse(limit = 20): void {
  after(async () => {
    try {
      const result = await deliverPending(limit);
      if (result.failed > 0) {
        console.warn(`[email] drain: sent ${result.sent}, failed ${result.failed}`);
      }
    } catch (error) {
      console.error('[email] drain failed', error);
    }
  });
}
