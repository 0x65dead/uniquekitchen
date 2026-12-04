/**
 * Resolve one Paystack transaction by asking Paystack about it.
 *
 * The operator half of the recovery procedure for a payment whose webhook
 * never arrived or whose initialize answer was lost. The transaction is
 * identified by the reference this application chose before the call — the
 * order number (`UK-11102026-3`) or the order number with a retry suffix
 * (`UK-11102026-3-R2`) — which is also how it is searched in Paystack's
 * dashboard. The expiry sweep logs the order number of every attempt it is
 * leaving alone for exactly this.
 *
 * Usage:
 *
 *     npm run task:reconcile-paystack-payment -- UK-11102026-3
 *
 * What it does, and deliberately all it does:
 *
 *  - reads the transaction from the authenticated verify endpoint, which is
 *    the only authority on what the transaction is and what it is worth;
 *  - matches it to a local payment row by reference, or failing that by
 *    Paystack's transaction id;
 *  - records it through the ordinary transactional path, which re-checks the
 *    amount, the currency, the reference and the provider before it changes
 *    any state.
 *
 * It cannot invent a payment, cannot mark an order paid on its own say-so,
 * and cannot be told an amount. If Paystack says the transaction is unpaid,
 * the order stays unpaid. Exits non-zero unless the transaction was read,
 * matched and applied.
 */

import { closePool } from '../src/lib/db.ts';
import { reconcilePaystackPayment } from '../src/server/payments.ts';

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set. See docs/ENVIRONMENT.md.');
    process.exitCode = 1;
    return;
  }

  const reference = process.argv[2]?.trim();
  if (!reference) {
    console.error(
      'Usage: npm run task:reconcile-paystack-payment -- <transaction reference>\n' +
        'The reference is the one this application sent, e.g. UK-11102026-3, read from the Paystack dashboard.',
    );
    process.exitCode = 1;
    return;
  }

  const outcome = await reconcilePaystackPayment(reference, 'reconcile');

  if (outcome.ok) {
    console.log(`reconciled ${reference}: ${outcome.note}`);
    return;
  }

  console.error(`could not reconcile ${reference} (${outcome.status}): ${outcome.note}`);
  process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error('reconcile failed:', error);
    process.exitCode = 1;
  })
  .finally(() => closePool());
