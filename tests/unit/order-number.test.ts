import { describe, expect, it } from 'vitest';

import {
  KITCHEN_PREFIX,
  ORDER_PREFIX,
  OrderReferenceError,
  assertReference,
  isValidOrderNumber,
  isValidReference,
  normaliseReference,
  parseReference,
} from '@/lib/order-number';
import { allocateKitchenReference, allocateOrderNumber } from '@/server/order-number';
import { businessDay, isoDayFromReference, referenceDay } from '@/lib/dates';
import type { Tx } from '@/lib/db';

/**
 * A stand-in for the database that reproduces the *contract* of
 * allocate_order_number: a monotonic counter per (prefix, day) that never
 * decrements and never repeats.
 *
 * This is a test double at the SQL boundary, not a substitute for testing the
 * real function. The genuine concurrency proof — many simultaneous transactions
 * against one Postgres row — lives in tests/integration/order-number.test.ts,
 * because a JavaScript fake cannot demonstrate row-level locking. What this file
 * proves is the TypeScript half: the day is taken from Lagos, the format is
 * exactly UK-DDMMYYYY-N, malformed values are rejected rather than written, and
 * the two prefixes count independently.
 */
function fakeTx(): Tx & { counters: Map<string, number>; calls: unknown[][] } {
  const counters = new Map<string, number>();
  const calls: unknown[][] = [];

  const allocate = (params: unknown[]): { reference: string } => {
    const prefix = String(params[0]);
    const day = String(params[1]);
    const key = `${prefix}|${day}`;
    const next = (counters.get(key) ?? 0) + 1;
    counters.set(key, next);
    return { reference: `${prefix}-${referenceDay(day)}-${next}` };
  };

  const tx = {
    counters,
    calls,
    async query<T>(text: string, params: unknown[] = []): Promise<T[]> {
      calls.push([text, params]);
      return [allocate(params) as unknown as T];
    },
    async queryOne<T>(_text: string, params: unknown[] = []): Promise<T> {
      calls.push([_text, params]);
      return allocate(params) as unknown as T;
    },
    async queryMaybe<T>(_text: string, params: unknown[] = []): Promise<T | null> {
      calls.push([_text, params]);
      return allocate(params) as unknown as T;
    },
    client: null as never,
  };

  return tx as Tx & { counters: Map<string, number>; calls: unknown[][] };
}

const SEP_14 = new Date('2026-09-14T09:00:00Z');
const SEP_15 = new Date('2026-09-15T09:00:00Z');

describe('order number allocation', () => {
  it('issues UK-14092026-1 for the first order of the day', async () => {
    const tx = fakeTx();
    const first = await allocateOrderNumber(tx, SEP_14);
    expect(first.value).toBe('UK-14092026-1');
    expect(first.sequence).toBe(1);
    expect(first.isoDay).toBe('2026-09-14');
    expect(first.prefix).toBe(ORDER_PREFIX);
  });

  it('issues UK-14092026-2 for the second order of the same day', async () => {
    const tx = fakeTx();
    await allocateOrderNumber(tx, SEP_14);
    const second = await allocateOrderNumber(tx, SEP_14);
    expect(second.value).toBe('UK-14092026-2');
    expect(second.sequence).toBe(2);
  });

  it('restarts at 1 on a new calendar day', async () => {
    const tx = fakeTx();
    await allocateOrderNumber(tx, SEP_14);
    await allocateOrderNumber(tx, SEP_14);
    const nextDay = await allocateOrderNumber(tx, SEP_15);
    expect(nextDay.value).toBe('UK-15092026-1');
    expect(nextDay.sequence).toBe(1);
  });

  it('produces no duplicates across a burst of allocations', async () => {
    const tx = fakeTx();
    const results = await Promise.all(
      Array.from({ length: 200 }, () => allocateOrderNumber(tx, SEP_14)),
    );
    const values = results.map((result) => result.value);
    expect(new Set(values).size).toBe(200);
    // And no gaps: 1..200 exactly once each.
    const sequences = results.map((result) => result.sequence).sort((a, b) => a - b);
    expect(sequences).toEqual(Array.from({ length: 200 }, (_, index) => index + 1));
  });

  it('counts kitchen enquiries independently of orders', async () => {
    const tx = fakeTx();
    await allocateOrderNumber(tx, SEP_14);
    await allocateOrderNumber(tx, SEP_14);
    const enquiry = await allocateKitchenReference(tx, SEP_14);
    expect(enquiry.value).toBe('KQ-14092026-1');
    expect(enquiry.prefix).toBe(KITCHEN_PREFIX);

    const nextOrder = await allocateOrderNumber(tx, SEP_14);
    expect(nextOrder.value).toBe('UK-14092026-3');
  });

  it('passes the Lagos calendar day to the database, not the server day', async () => {
    const tx = fakeTx();
    // 23:30 UTC on the 14th is 00:30 on the 15th in Lagos (UTC+1). The order
    // belongs to the 15th of September as far as the business is concerned.
    const lateNightUtc = new Date('2026-09-14T23:30:00Z');
    const allocated = await allocateOrderNumber(tx, lateNightUtc);
    expect(businessDay(lateNightUtc)).toBe('2026-09-15');
    expect(allocated.value).toBe('UK-15092026-1');
    const params = tx.calls[0]?.[1] as unknown[];
    expect(params[1]).toBe('2026-09-15');
  });

  it('never issues a COUNT query', async () => {
    const tx = fakeTx();
    await allocateOrderNumber(tx, SEP_14);
    const sql = String(tx.calls[0]?.[0] ?? '');
    expect(sql.toLowerCase()).not.toContain('count(');
    expect(sql).toContain('allocate_order_number');
  });
});

describe('reference parsing', () => {
  it('accepts a canonical order number', () => {
    const parsed = parseReference('UK-14092026-1');
    expect(parsed).not.toBeNull();
    expect(parsed?.sequence).toBe(1);
    expect(parsed?.isoDay).toBe('2026-09-14');
  });

  it('accepts multi-digit sequences', () => {
    expect(parseReference('UK-14092026-1247')?.sequence).toBe(1247);
  });

  it('rejects a zero sequence', () => {
    // The database CHECK forbids it too; both layers must agree.
    expect(parseReference('UK-14092026-0')).toBeNull();
    expect(isValidOrderNumber('UK-14092026-0')).toBe(false);
  });

  it('rejects a zero-padded sequence so one order has exactly one string', () => {
    expect(parseReference('UK-14092026-01')).toBeNull();
  });

  it('rejects an impossible calendar day', () => {
    expect(parseReference('UK-32092026-1')).toBeNull();
    expect(parseReference('UK-30022026-1')).toBeNull();
    expect(parseReference('UK-14132026-1')).toBeNull();
  });

  it('accepts a leap day in a leap year and rejects it otherwise', () => {
    expect(parseReference('UK-29022028-1')?.isoDay).toBe('2028-02-29');
    expect(parseReference('UK-29022026-1')).toBeNull();
  });

  it('rejects the wrong prefix and unknown prefixes', () => {
    expect(isValidOrderNumber('KQ-14092026-1')).toBe(false);
    expect(isValidReference('KQ-14092026-1')).toBe(true);
    expect(parseReference('XX-14092026-1')).toBeNull();
  });

  it('rejects injection attempts and junk', () => {
    for (const value of [
      "UK-14092026-1' OR '1'='1",
      'UK-14092026-1; DROP TABLE orders',
      'UK-14092026-1 UNION SELECT 1',
      'UK--14092026-1',
      'UK-1409202-1',
      'UK-140920266-1',
      '',
      '   ',
      'UK-14092026-',
      'UK-14092026-1.5',
      'UK-14092026-1e3',
      'UK-14092026--1',
    ]) {
      expect(parseReference(value), value).toBeNull();
    }
  });

  it('normalises what a customer plausibly types', () => {
    expect(normaliseReference('uk-14092026-1')).toBe('UK-14092026-1');
    expect(normaliseReference('  UK-14092026-1  ')).toBe('UK-14092026-1');
    expect(normaliseReference('uk 14092026 1')).toBe('UK-14092026-1');
    expect(normaliseReference('UK/14092026/1')).toBe('UK-14092026-1');
    expect(normaliseReference('nonsense')).toBeNull();
  });

  it('throws rather than returning a malformed reference', () => {
    expect(() => assertReference('UK-14092026-0', ORDER_PREFIX)).toThrow(OrderReferenceError);
    expect(() => assertReference('KQ-14092026-1', ORDER_PREFIX)).toThrow(/prefix/);
    // Returns the parsed form, not the string: `allocateReference` needs the day
    // and the sequence straight away, and parsing twice invites the two results
    // drifting apart.
    expect(assertReference('UK-14092026-9', ORDER_PREFIX)).toEqual({
      prefix: 'UK',
      isoDay: '2026-09-14',
      sequence: 9,
      value: 'UK-14092026-9',
    });
  });
});

describe('business day', () => {
  it('uses Africa/Lagos, one hour ahead of UTC', () => {
    expect(businessDay(new Date('2026-09-14T22:59:59Z'))).toBe('2026-09-14');
    expect(businessDay(new Date('2026-09-14T23:00:00Z'))).toBe('2026-09-15');
  });

  it('formats DDMMYYYY in the order the reference uses', () => {
    // 14 September, not 09 the 14th: the day comes first.
    expect(referenceDay('2026-09-14')).toBe('14092026');
    expect(referenceDay('2026-12-01')).toBe('01122026');
  });

  it('round-trips through the reference form', () => {
    expect(isoDayFromReference(referenceDay('2026-09-14'))).toBe('2026-09-14');
    expect(isoDayFromReference('32092026')).toBeNull();
  });

  it('rejects a malformed ISO day rather than guessing', () => {
    expect(() => referenceDay('14/09/2026')).toThrow();
    expect(() => referenceDay('2026-9-4')).toThrow();
  });
});
