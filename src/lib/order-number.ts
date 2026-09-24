/**
 * Customer-facing business identifiers.
 *
 *   Orders:            UK-DDMMYYYY-N   e.g. UK-14092026-1
 *   Kitchen enquiries: KQ-DDMMYYYY-N   e.g. KQ-14092026-1
 *
 * The sequence resets every calendar day *in Nigeria*, so the day component is
 * always computed in Africa/Lagos rather than UTC — otherwise an order placed at
 * 00:30 Lagos time would be stamped with the previous day. That calculation has
 * exactly one home, `lib/dates.ts`, which this module imports rather than
 * repeating: two implementations of "what day is it" is how UK-09142026 happens.
 *
 * This module only formats, parses and validates. It is pure and free of any
 * database or Node-only import, so client components rendering an order number
 * can use it without pulling `pg` into the browser bundle.
 *
 * Allocation is the database's job: see `allocate_order_number()` in
 * db/migrations/0001_init.sql, which uses an atomic upsert on a per-day counter
 * row, and `server/order-number.ts`, which calls it inside the order transaction.
 * Counting existing rows would race, and would re-use a cancelled order's number.
 *
 * Three functions do the reading, and the difference between them is the whole
 * ergonomics of the module:
 *
 *   isValidReference  — a type guard, for `if` statements
 *   parseReference    — total: returns null on anything malformed
 *   assertReference   — throws, for boundaries where malformed input is a bug
 *
 * Route handlers take the second (a bad URL is a 404, not a 500); code reading a
 * value the database just produced takes the third (a bad value there means an
 * invariant broke and must not be papered over).
 */

import { businessDay, isoDayFromReference, referenceDay } from './dates';

export const ORDER_PREFIX = 'UK' as const;
export const KITCHEN_PREFIX = 'KQ' as const;
export type ReferencePrefix = typeof ORDER_PREFIX | typeof KITCHEN_PREFIX;

/**
 * Anchored, and the sequence may not start with 0 — so `UK-14092026-0` and the
 * zero-padded `UK-14092026-01` are both rejected. One order therefore has
 * exactly one string form, which matters because that string is the lookup key
 * on the tracking page and the QR verification route.
 *
 * The same expression is duplicated as a CHECK constraint on
 * `orders.order_number`, so a malformed value cannot be persisted even if this
 * regex were loosened by mistake.
 */
const REFERENCE_PATTERN = /^(UK|KQ)-(\d{2})(\d{2})(\d{4})-([1-9]\d*)$/;

/**
 * Separators a customer might type or paste in place of the hyphens — spaces
 * from a wrapped email line, slashes from someone used to invoice numbers.
 * Only `normaliseReference` tolerates these; parsing stays strict.
 */
const SEPARATORS = /[\s/\\_.,|:]+/g;

/**
 * Named `OrderReferenceError` rather than `ReferenceError` because the latter is
 * a JavaScript builtin; shadowing it would make a genuine ReferenceError in this
 * module's scope resolve to ours and hide a real bug.
 */
export class OrderReferenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OrderReferenceError';
  }
}

export interface ParsedReference {
  prefix: ReferencePrefix;
  /**
   * The calendar day in Africa/Lagos, as YYYY-MM-DD.
   *
   * Named `isoDay` rather than `day` because a reference contains two renderings
   * of the same date — the DDMMYYYY inside the string and this ISO form — and an
   * unqualified `day` invites passing the wrong one to Postgres.
   */
  isoDay: string;
  sequence: number;
  /** The canonical string form, e.g. `UK-14092026-1`. */
  value: string;
}

/**
 * The current calendar day in Lagos as YYYY-MM-DD.
 *
 * Re-exported from `dates` under the name the order-number code reads best with.
 * `en-CA` formats as YYYY-MM-DD, which is also Postgres's date input format, so
 * this value passes straight into allocate_order_number(prefix, day).
 */
export { businessDay as lagosDay };

/** Render a YYYY-MM-DD day as the DDMMYYYY component of a reference. */
export function dayToReferenceDate(isoDay: string): string {
  try {
    return referenceDay(isoDay);
  } catch {
    throw new OrderReferenceError(`expected a YYYY-MM-DD day, received "${isoDay}"`);
  }
}

/**
 * Build a reference from its parts. The database function builds the same
 * string; this exists for tests, for display code, and for callers that already
 * hold the components.
 */
export function formatReference(
  prefix: ReferencePrefix,
  isoDay: string,
  sequence: number,
): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new OrderReferenceError(
      `sequence must be a positive whole number, received ${sequence}`,
    );
  }
  return `${prefix}-${dayToReferenceDate(isoDay)}-${sequence}`;
}

/**
 * Parse a reference into its components, or return null.
 *
 * Total by design: this is what the public verification and tracking routes call
 * with a value straight out of a URL, where "not a reference" is an ordinary 404
 * and must not throw. `UK-32092026-1` and `UK-29022026-1` are rejected here and
 * not merely by the regex — they match the shape but are not days that exist.
 */
export function parseReference(
  value: unknown,
  prefix?: ReferencePrefix,
): ParsedReference | null {
  if (typeof value !== 'string') return null;

  const match = REFERENCE_PATTERN.exec(value);
  if (!match) return null;

  const [, matchedPrefix, dd, mm, yyyy, sequence] = match;
  if (
    matchedPrefix === undefined ||
    dd === undefined ||
    mm === undefined ||
    yyyy === undefined ||
    sequence === undefined
  ) {
    return null;
  }
  if (prefix !== undefined && matchedPrefix !== prefix) return null;

  const isoDay = isoDayFromReference(`${dd}${mm}${yyyy}`);
  if (isoDay === null) return null;

  return {
    prefix: matchedPrefix as ReferencePrefix,
    isoDay,
    sequence: Number(sequence),
    value,
  };
}

/** True when the value is a structurally valid reference of the given prefix. */
export function isValidReference(value: unknown, prefix?: ReferencePrefix): value is string {
  return parseReference(value, prefix) !== null;
}

export function isValidOrderNumber(value: unknown): value is string {
  return isValidReference(value, ORDER_PREFIX);
}

export function isValidKitchenReference(value: unknown): value is string {
  return isValidReference(value, KITCHEN_PREFIX);
}

/**
 * Assert that a value is a well-formed reference, returning it parsed.
 *
 * This is the redundant TypeScript-side layer of the numbering guarantee: the
 * atomic sequence makes duplicates impossible, the UNIQUE constraint makes them
 * unpersistable, the CHECK constraint makes a malformed value unpersistable, and
 * this makes one unusable in application code.
 *
 * Returns the parsed form rather than the string so callers that need the day or
 * the sequence — `allocateReference` checks both — do not parse a second time.
 */
export function assertReference(value: unknown, prefix?: ReferencePrefix): ParsedReference {
  const parsed = parseReference(value);
  if (parsed === null) {
    throw new OrderReferenceError(
      `expected a reference of the form ${prefix ?? 'UK|KQ'}-DDMMYYYY-N, ` +
        `received ${JSON.stringify(value)}`,
    );
  }
  if (prefix !== undefined && parsed.prefix !== prefix) {
    throw new OrderReferenceError(
      `wrong prefix: expected ${prefix}, received ${parsed.prefix} ("${parsed.value}")`,
    );
  }
  return parsed;
}

/**
 * Normalise user input before lookup.
 *
 * Customers read order numbers off receipts, emails and phone screens, so this
 * tolerates lowercase, surrounding whitespace, spaces or slashes where the
 * hyphens should be, doubled hyphens, and the omitted prefix. What it never
 * tolerates is a malformed result: it returns null rather than a best guess, so
 * a typo becomes "we could not find that order" instead of someone else's order.
 *
 * Parsing stays strict on purpose. Forgiveness belongs at the input boundary,
 * not in the validator the database CHECK constraint mirrors.
 */
export function normaliseReference(
  input: unknown,
  prefix: ReferencePrefix = ORDER_PREFIX,
): string | null {
  if (typeof input !== 'string') return null;

  const collapsed = input
    .trim()
    .toUpperCase()
    .replace(SEPARATORS, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');

  // Someone who typed only "14092026-1" meant the prefix they were given.
  const candidate = /^\d{8}-\d+$/.test(collapsed) ? `${prefix}-${collapsed}` : collapsed;

  return isValidReference(candidate, prefix) ? candidate : null;
}

export function normaliseOrderNumber(input: unknown): string | null {
  return normaliseReference(input, ORDER_PREFIX);
}

export function normaliseKitchenReference(input: unknown): string | null {
  return normaliseReference(input, KITCHEN_PREFIX);
}
