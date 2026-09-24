/**
 * Database access.
 *
 * Plain SQL over node-postgres. No ORM: the schema in db/migrations is the
 * authoritative definition, and every query in this codebase is visible SQL
 * rather than a generated one — which matters for the order-number allocation
 * and the payment writes, where the exact locking behaviour is the point.
 */

import { Pool, type PoolClient, type QueryResultRow } from 'pg';

import { databaseConfig } from './config';
import { types } from 'pg';

// int8 (bigint) arrives as a string by default, which is correct — our money
// helpers parse it explicitly via koboFromDb. Make that intent explicit rather
// than relying on the default staying put.
types.setTypeParser(types.builtins.INT8, (value) => value);
// numeric likewise stays a string; nothing in this schema does float maths.
types.setTypeParser(types.builtins.NUMERIC, (value) => value);
// date columns (order_daily_sequences.day) should stay YYYY-MM-DD strings, not
// become Date objects that drift across time zones.
types.setTypeParser(types.builtins.DATE, (value) => value);

let pool: Pool | null = null;

export function getPool(): Pool {
  if (pool) return pool;

  const { connectionString, poolMax, ssl } = databaseConfig();

  pool = new Pool({
    connectionString,
    max: poolMax,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl,
  });

  pool.on('error', (error) => {
    // An idle client erroring must not take the process down.
    console.error('[db] idle client error', error.message);
  });

  return pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const result = await getPool().query<T>(text, params as unknown[]);
  return result.rows;
}

/** Exactly one row, or throw. For lookups where absence is a bug. */
export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T> {
  const rows = await query<T>(text, params);
  if (rows.length !== 1) {
    throw new Error(`expected exactly 1 row, got ${rows.length}`);
  }
  return rows[0]!;
}

/** At most one row. For lookups where absence is an ordinary outcome. */
export async function queryMaybe<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  if (rows.length > 1) {
    throw new Error(`expected at most 1 row, got ${rows.length}`);
  }
  return rows[0] ?? null;
}

export interface Tx {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: readonly unknown[],
  ): Promise<T[]>;
  queryOne<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: readonly unknown[],
  ): Promise<T>;
  queryMaybe<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: readonly unknown[],
  ): Promise<T | null>;
  client: PoolClient;
}

/**
 * Run a unit of work in a transaction, rolling back on any throw.
 *
 * Checkout uses this so that allocating the order number, inserting the order,
 * inserting its items and reserving stock either all happen or none do.
 */
export async function withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const tx: Tx = {
      client,
      async query<R extends QueryResultRow = QueryResultRow>(
        text: string,
        params: readonly unknown[] = [],
      ) {
        const result = await client.query<R>(text, params as unknown[]);
        return result.rows;
      },
      async queryOne<R extends QueryResultRow = QueryResultRow>(
        text: string,
        params: readonly unknown[] = [],
      ) {
        const rows = await tx.query<R>(text, params);
        if (rows.length !== 1) throw new Error(`expected exactly 1 row, got ${rows.length}`);
        return rows[0]!;
      },
      async queryMaybe<R extends QueryResultRow = QueryResultRow>(
        text: string,
        params: readonly unknown[] = [],
      ) {
        const rows = await tx.query<R>(text, params);
        if (rows.length > 1) throw new Error(`expected at most 1 row, got ${rows.length}`);
        return rows[0] ?? null;
      },
    };
    const result = await fn(tx);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('[db] rollback failed', (rollbackError as Error).message);
    }
    throw error;
  } finally {
    client.release();
  }
}

/** Postgres error codes we branch on by name rather than by magic string. */
export const PG_ERROR = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  CHECK_VIOLATION: '23514',
  SERIALIZATION_FAILURE: '40001',
  DEADLOCK_DETECTED: '40P01',
} as const;

export function isPgError(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
