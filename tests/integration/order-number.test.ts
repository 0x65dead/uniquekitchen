/**
 * The order-number invariant, proven against a real database.
 *
 * The unit test proves the TypeScript half with a fake. This file proves the half
 * a fake cannot: that `allocate_order_number` is safe when many transactions
 * contend for the same (prefix, day) row at the same instant, using real
 * connections and real row locks.
 *
 * These tests use test-only prefixes and days far outside anything the
 * application allocates, and delete their own rows afterwards, so running them
 * against a development database cannot disturb real numbering.
 */

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { query, withTransaction } from '@/lib/db';
import { parseReference } from '@/lib/order-number';
import { allocateReference } from '@/server/order-number';

/**
 * A day nobody will ever trade on. Using a distinct day per test rather than a
 * distinct prefix keeps the CHECK-constrained UK/KQ prefixes under test — a
 * made-up prefix would exercise a code path the application never takes.
 */
const DAY_A = '2099-01-14';
const DAY_B = '2099-01-15';
const TEST_DAYS = [DAY_A, DAY_B];

async function cleanup(): Promise<void> {
  await query(`DELETE FROM order_daily_sequences WHERE day = ANY($1::date[])`, [TEST_DAYS]);
}

afterEach(cleanup);
afterAll(cleanup);

/** Call the SQL function directly, one transaction per call. */
async function allocate(prefix: string, day: string): Promise<string> {
  return withTransaction(async (tx) => {
    const row = await tx.queryOne<{ reference: string }>(
      `SELECT allocate_order_number($1, $2::date) AS reference`,
      [prefix, day],
    );
    return row.reference;
  });
}

describe('allocate_order_number', () => {
  it('issues 1, 2, 3 in order for the same day', async () => {
    expect(await allocate('UK', DAY_A)).toBe('UK-14012099-1');
    expect(await allocate('UK', DAY_A)).toBe('UK-14012099-2');
    expect(await allocate('UK', DAY_A)).toBe('UK-14012099-3');
  });

  it('restarts at 1 on the next day', async () => {
    await allocate('UK', DAY_A);
    await allocate('UK', DAY_A);
    expect(await allocate('UK', DAY_B)).toBe('UK-15012099-1');
  });

  it('keeps UK and KQ sequences independent', async () => {
    await allocate('UK', DAY_A);
    await allocate('UK', DAY_A);
    expect(await allocate('KQ', DAY_A)).toBe('KQ-14012099-1');
    expect(await allocate('UK', DAY_A)).toBe('UK-14012099-3');
  });

  /**
   * The one that matters.
   *
   * 100 independent transactions, all started before any of them commits, all
   * contending for the same sequence row. The correct outcome is 100 distinct
   * numbers covering 1..100 with no duplicate and no gap. A COUNT(*)-based
   * implementation fails this test loudly and repeatedly.
   */
  it('allocates 100 concurrent numbers with no duplicates and no gaps', async () => {
    const results = await Promise.all(
      Array.from({ length: 100 }, () => allocate('UK', DAY_A)),
    );

    expect(results).toHaveLength(100);
    expect(new Set(results).size).toBe(100);

    const sequences = results
      .map((value) => parseReference(value)?.sequence)
      .filter((value): value is number => typeof value === 'number')
      .sort((a, b) => a - b);

    expect(sequences).toHaveLength(100);
    expect(sequences).toEqual(Array.from({ length: 100 }, (_, index) => index + 1));

    for (const value of results) {
      expect(value).toMatch(/^UK-14012099-[1-9]\d*$/);
    }
  });

  it('recycles the value when a transaction rolls back, so only committed orders own a number', async () => {
    expect(await allocate('UK', DAY_A)).toBe('UK-14012099-1');

    // A checkout that allocates then fails: the increment rolls back with the
    // transaction, so the value returns to the sequence.
    await expect(
      withTransaction(async (tx) => {
        await tx.queryOne(`SELECT allocate_order_number('UK', $1::date)`, [DAY_A]);
        throw new Error('simulated checkout failure');
      }),
    ).rejects.toThrow('simulated checkout failure');

    // This is exactly why the idempotency reservation in checkout_attempts is
    // taken BEFORE allocation. A duplicate submission that reached allocation
    // would consume a value and then roll back — harmless here, but it means a
    // number is only ever owned by an order that actually committed.
    expect(await allocate('UK', DAY_A)).toBe('UK-14012099-2');
  });

  it('never decrements the stored sequence', async () => {
    await allocate('UK', DAY_A);
    await allocate('UK', DAY_A);
    await allocate('UK', DAY_A);
    const before = await query<{ last_value: number }>(
      `SELECT last_value FROM order_daily_sequences WHERE prefix = 'UK' AND day = $1::date`,
      [DAY_A],
    );
    expect(before[0]?.last_value).toBe(3);

    // Deleting orders must not affect numbering. There are no orders here, but
    // the point is that nothing in the schema ties the sequence to a row count.
    await query(`DELETE FROM orders WHERE order_number LIKE 'UK-14012099-%'`);

    expect(await allocate('UK', DAY_A)).toBe('UK-14012099-4');
  });
});

describe('order_number constraints', () => {
  it('rejects a malformed order number at the database boundary', async () => {
    for (const bad of ['UK-14012099-0', 'uk-14012099-1', 'UK-1401209-1', 'ORDER-1', '']) {
      await expect(
        query(
          `INSERT INTO orders (order_number, verification_token, subtotal_kobo, discount_kobo,
                               delivery_kobo, tax_kobo, total_kobo, contact_name, guest_email,
                               contact_phone, delivery_address)
           VALUES ($1, 'x', 0, 0, 0, 0, 0, 'Test', 'test@example.com', '+2348000000000', '{}'::jsonb)`,
          [bad],
        ),
        bad,
      ).rejects.toThrow();
    }
  });

  it('rejects a duplicate order number', async () => {
    const number = 'UK-14012099-9001';
    const insert = (): Promise<unknown> =>
      query(
        `INSERT INTO orders (order_number, verification_token, subtotal_kobo, discount_kobo,
                             delivery_kobo, tax_kobo, total_kobo, contact_name, guest_email,
                             contact_phone, delivery_address)
         VALUES ($1, 'x', 1000, 0, 0, 0, 1000, 'Test', 'test@example.com', '+2348000000000', '{}'::jsonb)`,
        [number],
      );

    try {
      await insert();
      await expect(insert()).rejects.toThrow(/duplicate key|unique/i);
    } finally {
      await query(`DELETE FROM orders WHERE order_number = $1`, [number]);
    }
  });
});

describe('allocateReference', () => {
  it('returns a parsed reference for the current Lagos day', async () => {
    const parsed = await withTransaction((tx) =>
      allocateReference(tx, 'UK', new Date('2099-01-14T09:00:00Z')),
    );
    expect(parsed.value).toBe('UK-14012099-1');
    expect(parsed.isoDay).toBe('2099-01-14');
    expect(parsed.sequence).toBe(1);
  });
});
