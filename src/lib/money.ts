/**
 * Money handling for Unique Kitchen.
 *
 * Every monetary value in this codebase is an integer number of kobo — the
 * minor unit of the Nigerian naira. dLocal's country reference gives NGN two
 * decimal places, so 1 naira = 100 kobo.
 *
 * Floating-point naira is never used for storage or arithmetic. The only
 * place decimals appear is at the provider boundary (dLocal takes a decimal
 * amount) and in display strings.
 */

export const CURRENCY = 'NGN' as const;
export const MINOR_UNITS_PER_MAJOR = 100;

/** Largest value we accept, to keep every intermediate below Number.MAX_SAFE_INTEGER. */
export const MAX_KOBO = 1_000_000_000_000; // ₦10 billion

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

/**
 * Assert a value is a usable kobo amount: a safe, non-negative integer.
 * Called at every boundary where a number enters the pricing pipeline.
 */
export function assertKobo(value: unknown, label = 'amount'): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new MoneyError(`${label} must be a finite number, received ${String(value)}`);
  }
  if (!Number.isInteger(value)) {
    throw new MoneyError(`${label} must be a whole number of kobo, received ${value}`);
  }
  if (value < 0) {
    throw new MoneyError(`${label} must not be negative, received ${value}`);
  }
  if (value > MAX_KOBO) {
    throw new MoneyError(`${label} exceeds the maximum supported amount`);
  }
}

/**
 * Parse a value coming out of Postgres. `pg` returns int8 columns as strings to
 * avoid silent precision loss, so bigint columns arrive here as strings.
 */
export function koboFromDb(value: string | number | null | undefined, label = 'amount'): number {
  if (value === null || value === undefined) {
    throw new MoneyError(`${label} is missing`);
  }
  const n = typeof value === 'string' ? Number(value) : value;
  assertKobo(n, label);
  return n;
}

/**
 * Convert naira (possibly with decimals) to kobo, rounding half away from zero.
 *
 * The conversion runs on the decimal string, not on the double, because the
 * double is not the number anyone wrote: `1.005` parses to
 * 1.00499999999999989..., so `Math.round(1.005 * 100)` gives 100 — a kobo short
 * of the 100.5 the digits say. `String()` yields the shortest decimal that
 * round-trips to a double, which for a value that entered as a literal or as
 * JSON is exactly the literal, so it is the digits that get rounded.
 *
 * This matters most at the payment boundary. `providerAmountToKobo` is how a
 * webhook's reported amount is checked against what we asked dLocal to charge,
 * and a comparison that decides whether an order is paid has to be exact.
 */
export function nairaToKobo(naira: number): number {
  if (typeof naira !== 'number' || !Number.isFinite(naira)) {
    throw new MoneyError(`cannot convert ${String(naira)} to kobo`);
  }
  // 2 == log10(MINOR_UNITS_PER_MAJOR): shifting the point two places is what
  // turns naira into kobo.
  const kobo = shiftDecimalPoint(naira, 2);
  assertKobo(kobo);
  return kobo;
}

/**
 * `value * 10 ** places`, rounded half away from zero, computed on the decimal
 * digits rather than in binary.
 *
 * This replaces an `+ Number.EPSILON * Math.sign(naira)` guard that could not
 * have worked. `Number.EPSILON` is the distance between adjacent doubles at
 * 1.0; at magnitude 100 that distance is over sixty times larger, so adding
 * EPSILON there changes nothing whatsoever. Plain rounding was carrying the
 * 19.99 case by itself, and anything that landed just under a half — which is
 * precisely where a decimal like 1.005 lands — fell through.
 */
function shiftDecimalPoint(value: number, places: number): number {
  const text = String(value);

  // Exponential notation shows up only below 1e-6 and at or above 1e21. Both
  // lie outside every amount this system handles: the first is a fraction of a
  // kobo, the second is rejected by assertKobo. They take the binary path
  // rather than justifying a notation parser for inputs that cannot reach a
  // real order.
  if (text.includes('e') || text.includes('E')) {
    return Math.round(value * 10 ** places);
  }

  const negative = text.startsWith('-');
  const digits = negative ? text.slice(1) : text;
  const dot = digits.indexOf('.');
  const whole = dot === -1 ? digits : digits.slice(0, dot);
  const fraction = dot === -1 ? '' : digits.slice(dot + 1);

  // Exactly one digit beyond those we keep decides the rounding: at 5 or above
  // the result goes up regardless of what follows, below 5 it goes down.
  // That is ties-away-from-zero, so 100.5 kobo becomes 101 rather than quietly
  // shaving a kobo off every price ending in a half.
  const padded = fraction.padEnd(places + 1, '0');
  const magnitude = Number(whole + padded.slice(0, places));
  const shifted = padded.charCodeAt(places) >= 0x35 /* '5' */ ? magnitude + 1 : magnitude;

  return negative ? -shifted : shifted;
}

/**
 * Convert kobo to the decimal amount dLocal expects in a payment request.
 * Returns a number with at most 2 decimal places.
 */
export function koboToProviderAmount(kobo: number): number {
  assertKobo(kobo);
  return Number((kobo / MINOR_UNITS_PER_MAJOR).toFixed(2));
}

/**
 * Convert a provider decimal amount back to kobo for comparison against our
 * own records. Used when verifying that a webhook reports the amount we asked
 * for — the core defence against amount tampering.
 */
export function providerAmountToKobo(amount: number | string): number {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(n)) {
    throw new MoneyError(`provider amount ${String(amount)} is not a number`);
  }
  return nairaToKobo(n);
}

/** Add kobo amounts with overflow checking. */
export function addKobo(...amounts: number[]): number {
  let total = 0;
  for (const amount of amounts) {
    assertKobo(amount);
    total += amount;
  }
  assertKobo(total, 'total');
  return total;
}

/** Subtract, clamping at zero — a discount can never produce a negative total. */
export function subtractKobo(from: number, amount: number): number {
  assertKobo(from);
  assertKobo(amount);
  return Math.max(0, from - amount);
}

/** Multiply a unit price by a whole quantity. */
export function multiplyKobo(unit: number, quantity: number): number {
  assertKobo(unit, 'unit price');
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new MoneyError(`quantity must be a non-negative whole number, received ${quantity}`);
  }
  const total = unit * quantity;
  assertKobo(total, 'line total');
  return total;
}

/**
 * Apply a percentage, rounding down so the customer is never charged a kobo
 * more than the stated percentage implies.
 */
export function percentageOfKobo(amount: number, percent: number): number {
  assertKobo(amount);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new MoneyError(`percent must be between 0 and 100, received ${percent}`);
  }
  return Math.floor((amount * percent) / 100);
}

const nairaFormatter = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const nairaFormatterWithKobo = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format kobo for display: "₦45,000". Whole-naira amounts drop the decimals —
 * Nigerian retail prices are quoted in whole naira and the trailing ".00" is
 * visual noise. Amounts with kobo keep both digits so nothing is hidden.
 */
export function formatNaira(kobo: number): string {
  assertKobo(kobo);
  const naira = kobo / MINOR_UNITS_PER_MAJOR;
  const formatter = kobo % MINOR_UNITS_PER_MAJOR === 0 ? nairaFormatter : nairaFormatterWithKobo;
  // Intl renders NGN as "NGN 45,000" in some ICU builds; normalise to ₦ so the
  // storefront is consistent regardless of the runtime's ICU data.
  return formatter.format(naira).replace(/^NGN\s?/, '₦');
}

/** Format without the currency mark, for table columns that carry their own header. */
export function formatAmount(kobo: number): string {
  assertKobo(kobo);
  return formatNaira(kobo).replace('₦', '');
}
