/**
 * Resolve one dLocal Go payment by asking the provider about it.
 *
 * The operator half of the recovery procedure in `docs/DLOCAL-GO.md`. It exists
 * because dLocal Go documents no lookup by merchant `order_id`: if a creation
 * POST goes unanswered, this application deliberately refuses to send it again
 * — re-sending is how a customer gets charged twice — and the attempt waits
 * here instead, marked `payment.create_ambiguous`.
 *
 * Usage:
 *
 *     npm run task:reconcile-go-payment -- DP-271183
 *
 * Where to get that id: the dLocal Go dashboard, searched by the `order_id`
 * this application sent, which is the order number (`UK-11102026-3`) or the
 * order number with a retry suffix (`UK-11102026-3-R2`). The expiry sweep logs
 * the order number of every attempt it is leaving alone for exactly this.
 *
 * What it does, and deliberately all it does:
 *
 *  - reads the payment from the authenticated Go API, which is the only
 *    authority on what the payment is and what it is worth;
 *  - matches it to a local payment row by provider payment id, or failing that
 *    by the merchant `order_id` the provider echoes back;
 *  - records it through the ordinary transactional path, which re-checks the
 *    amount, the currency, the merchant order id and the provider before it
 *    changes any state.
 *
 * It cannot invent a payment, cannot mark an order paid on its own say-so, and
 * cannot be told an amount. If the provider says PENDING, the order stays
 * unpaid. Exits non-zero unless the payment was read, matched and applied.
 */

import { closePool } from '../src/lib/db.ts';
import { reconcileGoPayment } from '../src/server/payments.ts';

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set. See docs/ENVIRONMENT.md.');
    process.exitCode = 1;
    return;
  }

  const paymentId = process.argv[2]?.trim();
  if (!paymentId) {
    console.error(
      'Usage: npm run task:reconcile-go-payment -- <provider payment id>\n' +
        'The id is dLocal Go\'s own, e.g. DP-271183, read from the Go dashboard.',
    );
    process.exitCode = 1;
    return;
  }

  const outcome = await reconcileGoPayment(paymentId, 'reconcile');

  if (outcome.ok) {
    console.log(`reconciled ${paymentId}: ${outcome.note}`);
    return;
  }

  console.error(`could not reconcile ${paymentId} (${outcome.status}): ${outcome.note}`);
  process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error('reconcile failed:', error);
    process.exitCode = 1;
  })
  .finally(() => closePool());
