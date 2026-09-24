/**
 * Allocating customer-facing reference numbers — server only.
 *
 * The whole correctness argument lives here and in the SQL function it calls.
 *
 * Requirement: UK-DDMMYYYY-N, N resetting to 1 each Nigerian calendar day,
 * never duplicated, never reused, safe under concurrent checkout.
 *
 * How it is satisfied:
 *
 *  1. `allocate_order_number(prefix, day)` performs
 *       INSERT INTO order_daily_sequences ... ON CONFLICT (prefix, day)
 *       DO UPDATE SET last_value = last_value + 1 RETURNING last_value
 *     A conflicting INSERT takes a row-level lock on the existing counter row;
 *     concurrent transactions queue on that lock and each receives a distinct
 *     `last_value`. There is no read-then-write window in which two sessions can
 *     both observe the same value.
 *
 *  2. `SELECT count(*) FROM orders WHERE placed_at::date = today` is never used.
 *     There is no count(*) anywhere in this file and there must never be. It
 *     would be wrong twice over: two concurrent transactions read the same count
 *     before either commits, and a cancelled or deleted order would let its
 *     number be handed out a second time.
 *
 *  3. `orders.order_number` carries a UNIQUE constraint plus a CHECK on the
 *     format. Even a future bug in this file cannot persist a duplicate or a
 *     malformed number — the database refuses the row.
 *
 *  4. The counter only increases. Cancelling or deleting an order does not
 *     decrement it, so numbers are never reissued.
 *
 *  5. The day is computed in Africa/Lagos, so the sequence rolls over at
 *     Nigerian midnight rather than UTC midnight.
 *
 *  6. Checkout takes its idempotency reservation in `checkout_attempts` *before*
 *     calling this, so a double-tapped "Place order" never reaches allocation
 *     and never burns a sequence value.
 *
 * Allocation must happen inside the same transaction as the order insert, so
 * these functions take a `Tx` rather than reaching for the pool themselves —
 * making that a type-level requirement instead of a comment somebody can miss.
 */

import type { Tx } from '@/lib/db';
import { businessDay } from '@/lib/dates';
import {
  KITCHEN_PREFIX,
  ORDER_PREFIX,
  type ParsedReference,
  type ReferencePrefix,
  assertReference,
} from '@/lib/order-number';

export class AllocationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AllocationError';
  }
}

/**
 * Allocate the next reference for the given prefix on the given instant's
 * Lagos day.
 *
 * Returns the parsed reference so callers get the day and sequence without
 * re-parsing — and so a malformed value from the database is caught here rather
 * than surfacing later as a broken receipt.
 */
export async function allocateReference(
  tx: Tx,
  prefix: ReferencePrefix,
  at: Date = new Date(),
): Promise<ParsedReference> {
  if (Number.isNaN(at.getTime())) {
    throw new AllocationError('cannot allocate a reference from an invalid date');
  }
  const day = businessDay(at);

  const row = await tx.queryOne<{ reference: string }>(
    'SELECT allocate_order_number($1, $2::date) AS reference',
    [prefix, day],
  );

  // Belt and braces: the database builds the string, but a future change to the
  // function must not be able to slip a malformed reference past us.
  let parsed: ParsedReference;
  try {
    parsed = assertReference(row.reference, prefix);
  } catch (error) {
    throw new AllocationError(
      `allocate_order_number returned "${row.reference}", which is not a valid ${prefix} ` +
        `reference (${(error as Error).message})`,
    );
  }

  if (parsed.isoDay !== day) {
    throw new AllocationError(
      `allocate_order_number returned a reference for ${parsed.isoDay} but ${day} was requested`,
    );
  }

  return parsed;
}

/** Allocate the next UK-DDMMYYYY-N for today in Lagos. */
export function allocateOrderNumber(tx: Tx, at?: Date): Promise<ParsedReference> {
  return allocateReference(tx, ORDER_PREFIX, at);
}

/** Allocate the next KQ-DDMMYYYY-N for a custom kitchen enquiry. */
export function allocateKitchenReference(tx: Tx, at?: Date): Promise<ParsedReference> {
  return allocateReference(tx, KITCHEN_PREFIX, at);
}

/**
 * Read the current counter without advancing it.
 *
 * Admin reporting only — "42 orders numbered today". Never use this to derive
 * the next number: reading and then writing is exactly the race the atomic
 * upsert exists to avoid.
 */
export async function peekSequence(
  tx: Tx,
  prefix: ReferencePrefix,
  at: Date = new Date(),
): Promise<number> {
  const row = await tx.queryMaybe<{ last_value: number }>(
    'SELECT last_value FROM order_daily_sequences WHERE prefix = $1 AND day = $2::date',
    [prefix, businessDay(at)],
  );
  return row?.last_value ?? 0;
}
