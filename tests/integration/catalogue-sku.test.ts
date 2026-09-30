/**
 * SKU allocation, proven against a real database.
 *
 * The unit test proves the formatting. This file proves the half a fake cannot:
 * that `allocate_product_sku` issues a distinct code to every caller when many
 * of them contend for the same counter row at the same instant, and that a
 * number it has handed out never comes back.
 *
 * `SELECT max(sku) + 1` passes every test in the unit file and fails the
 * concurrency test here, loudly and repeatedly. That is the test that earns its
 * keep.
 *
 * TEST-ONLY PREFIXES. Unlike the order-number suite — which uses the real UK/KQ
 * prefixes on a day nobody will trade on — the SKU counter is keyed by prefix
 * alone. There is no second dimension to isolate on, so exercising 'FUR' here
 * would permanently advance the counter the shop actually issues from. 'ZZT'
 * and 'ZZU' are valid department codes by shape and belong to no department, so
 * these rows can be created and deleted without touching a real sequence.
 */

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { query, withTransaction } from '@/lib/db';
import { parseSku } from '@/lib/sku';

const PREFIX = 'ZZT';
const OTHER = 'ZZU';
const TEST_PREFIXES = [PREFIX, OTHER];

async function cleanup(): Promise<void> {
  await query(`DELETE FROM product_sku_sequences WHERE prefix = ANY($1::text[])`, [TEST_PREFIXES]);
}

afterEach(cleanup);
afterAll(cleanup);

/** One allocation, one transaction — exactly as `createProduct` calls it. */
async function allocate(prefix: string): Promise<string> {
  return withTransaction(async (tx) => {
    const row = await tx.queryOne<{ sku: string }>(`SELECT allocate_product_sku($1) AS sku`, [
      prefix,
    ]);
    return row.sku;
  });
}

async function counter(prefix: string): Promise<number | null> {
  const rows = await query<{ last_value: number }>(
    `SELECT last_value FROM product_sku_sequences WHERE prefix = $1`,
    [prefix],
  );
  return rows[0]?.last_value ?? null;
}

describe('allocate_product_sku', () => {
  it('issues the department code in the shape the catalogue uses', async () => {
    expect(await allocate(PREFIX)).toBe('UK-ZZT-0001');
  });

  it('counts up, one at a time', async () => {
    expect(await allocate(PREFIX)).toBe('UK-ZZT-0001');
    expect(await allocate(PREFIX)).toBe('UK-ZZT-0002');
    expect(await allocate(PREFIX)).toBe('UK-ZZT-0003');
  });

  it('keeps each department on its own sequence', async () => {
    // A new furniture product must not take its number from the kitchen shelf.
    await allocate(PREFIX);
    await allocate(PREFIX);
    expect(await allocate(OTHER)).toBe('UK-ZZU-0001');
    expect(await allocate(PREFIX)).toBe('UK-ZZT-0003');
  });

  it('round-trips through the TypeScript parser', async () => {
    const sku = await allocate(PREFIX);
    expect(parseSku(sku)).toEqual({ prefix: PREFIX, value: 1 });
  });

  /**
   * The one that matters.
   *
   * 100 independent transactions, all started before any of them commits, all
   * contending for the same counter row. The correct outcome is 100 distinct
   * codes covering 1..100 with no duplicate and no gap.
   *
   * This is the brief's "two admins must never collide", scaled up until a
   * read-then-write implementation cannot get lucky.
   */
  it('allocates 100 concurrent SKUs with no duplicates and no gaps', async () => {
    const results = await Promise.all(Array.from({ length: 100 }, () => allocate(PREFIX)));

    expect(results).toHaveLength(100);
    expect(new Set(results).size).toBe(100);

    const values = results
      .map((sku) => parseSku(sku)?.value)
      .filter((value): value is number => typeof value === 'number')
      .sort((a, b) => a - b);
    expect(values).toEqual(Array.from({ length: 100 }, (_, index) => index + 1));

    for (const sku of results) expect(sku).toMatch(/^UK-ZZT-\d{4,}$/);
  });

  it('does not interleave two departments under contention', async () => {
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, index) => allocate(index % 2 === 0 ? PREFIX : OTHER)),
    );
    const first = results.filter((sku) => sku.startsWith('UK-ZZT-'));
    const second = results.filter((sku) => sku.startsWith('UK-ZZU-'));
    expect(new Set(first).size).toBe(20);
    expect(new Set(second).size).toBe(20);
  });

  it('never decrements, so a retired SKU is never reissued', async () => {
    await allocate(PREFIX);
    await allocate(PREFIX);
    await allocate(PREFIX);
    expect(await counter(PREFIX)).toBe(3);

    // Deleting products cannot affect numbering, because nothing in the schema
    // ties the counter to a row count. A gap in the SKU series is the correct
    // outcome of a deletion; a reused code is not.
    await query(`DELETE FROM products WHERE sku LIKE 'UK-ZZT-%'`);

    expect(await allocate(PREFIX)).toBe('UK-ZZT-0004');
    expect(await counter(PREFIX)).toBe(4);
  });

  it('returns the value when the caller rolls back, because nothing was created', async () => {
    // `createProduct` allocates and inserts in one transaction. A create that
    // fails validation partway through must not burn a code — and it does not,
    // because the counter increment rolls back with everything else. This is
    // not a contradiction of "never reissues": no product ever held this code.
    expect(await allocate(PREFIX)).toBe('UK-ZZT-0001');

    await expect(
      withTransaction(async (tx) => {
        await tx.queryOne(`SELECT allocate_product_sku($1)`, [PREFIX]);
        throw new Error('simulated create failure');
      }),
    ).rejects.toThrow('simulated create failure');

    expect(await allocate(PREFIX)).toBe('UK-ZZT-0002');
  });

  it('widens past 9999 rather than wrapping', async () => {
    // A wider SKU is a cosmetic problem. A wrapped one is a duplicate.
    await query(
      `INSERT INTO product_sku_sequences (prefix, last_value) VALUES ($1, 9999)
       ON CONFLICT (prefix) DO UPDATE SET last_value = 9999`,
      [PREFIX],
    );
    expect(await allocate(PREFIX)).toBe('UK-ZZT-10000');
    expect(await allocate(PREFIX)).toBe('UK-ZZT-10001');
  });

  it('refuses a prefix that is not a department code', async () => {
    // The guard is in the function, not only in the caller, so a bad caller
    // cannot create junk counter rows that then look authoritative to whoever
    // reads this table next.
    for (const bad of ['fur', 'F', 'FURNITURE', '', ' FUR', 'F-R', "'; DROP TABLE products; --", '123']) {
      await expect(allocate(bad), bad).rejects.toThrow(/invalid prefix|invalid_parameter_value/i);
    }
    await expect(allocate(null as unknown as string)).rejects.toThrow();

    const junk = await query<{ prefix: string }>(
      `SELECT prefix FROM product_sku_sequences WHERE prefix !~ '^[A-Z]{2,4}$'`,
    );
    expect(junk).toEqual([]);
  });

  it('enforces uniqueness at the database, not merely by convention', async () => {
    // The allocator is what makes collisions unlikely; this index is what makes
    // them impossible. Both are load-bearing — the second one is why
    // `createProduct` can safely retry rather than trust its own read.
    const rows = await query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE tablename = 'products' AND indexdef ILIKE '%UNIQUE%(sku)%'`,
    );
    expect(rows.length).toBeGreaterThan(0);
  });
});
