/**
 * Dates, in the timezone the business actually operates in.
 *
 * Order numbers embed a calendar day: UK-14092026-1. Which day that is has to be
 * decided in Africa/Lagos, not in whatever timezone the server happens to run
 * in. A container in UTC would otherwise roll the sequence over at 1am Lagos
 * time, so orders placed at 00:30 on the 15th would be numbered ...14092026...
 * and a customer service agent looking for "yesterday's orders" would find them
 * filed under the wrong date.
 *
 * Everything here is derived from Intl, which ships with Node and handles WAT
 * without a timezone database dependency. Nigeria observes UTC+1 year round with
 * no daylight saving, but hard-coding +1 would be a latent bug the day that
 * changes; Intl reads the IANA database instead.
 */

export const BUSINESS_TIMEZONE = 'Africa/Lagos';

/**
 * en-CA gives ISO order (YYYY-MM-DD) directly, which avoids reassembling parts
 * and mis-ordering month and day — the exact mistake that would produce
 * UK-09142026 instead of UK-14092026.
 */
const ISO_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The current calendar day in Lagos, as `YYYY-MM-DD`. */
export function businessDay(at: Date = new Date()): string {
  return ISO_DAY.format(at);
}

/**
 * `DDMMYYYY`, the form embedded in a customer-facing reference.
 *
 * Takes an ISO day rather than a Date so that the value written into an order
 * number is provably the same value passed to the database sequence — one
 * conversion, one source.
 */
export function referenceDay(isoDay: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay);
  if (!match) throw new Error(`referenceDay: expected YYYY-MM-DD, received ${isoDay}`);
  // Indexed explicitly rather than destructured: with noUncheckedIndexedAccess a
  // destructured group is `string | undefined`, which a template literal would
  // happily render as the text "undefined" instead of failing.
  const year = match[1] as string;
  const month = match[2] as string;
  const day = match[3] as string;
  return `${day}${month}${year}`;
}

/** Inverse of referenceDay, for parsing a reference a customer typed or scanned. */
export function isoDayFromReference(ddmmyyyy: string): string | null {
  const match = /^(\d{2})(\d{2})(\d{4})$/.exec(ddmmyyyy);
  if (!match) return null;
  const day = match[1] as string;
  const month = match[2] as string;
  const year = match[3] as string;
  const iso = `${year}-${month}-${day}`;
  // Reject 32/13 and 30 February rather than trusting the shape. Constructing at
  // midday UTC and round-tripping through toISOString catches every out-of-range
  // component without a calendar table.
  const parsed = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10) === iso ? iso : null;
}

const DISPLAY = new Intl.DateTimeFormat('en-NG', {
  timeZone: BUSINESS_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const DISPLAY_WITH_TIME = new Intl.DateTimeFormat('en-NG', {
  timeZone: BUSINESS_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** "14 Sep 2026" — for receipts, emails and order lists. */
export function formatDate(value: Date | string): string {
  return DISPLAY.format(toDate(value));
}

/** "14 Sep 2026, 3:42 pm" — for timelines where the time matters. */
export function formatDateTime(value: Date | string): string {
  return DISPLAY_WITH_TIME.format(toDate(value));
}

function toDate(value: Date | string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid date: ${String(value)}`);
  return date;
}

/**
 * Relative phrasing for order timelines ("2 hours ago"). Falls back to an
 * absolute date past a week, because "23 days ago" is harder to act on than a
 * date.
 */
export function formatRelative(value: Date | string, now: Date = new Date()): string {
  const date = toDate(value);
  const seconds = Math.round((now.getTime() - date.getTime()) / 1000);
  if (seconds < 0) return formatDateTime(date);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days <= 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return formatDate(date);
}

/** A future instant, for payment expiry horizons. */
export function hoursFromNow(hours: number, from: Date = new Date()): Date {
  return new Date(from.getTime() + hours * 3600 * 1000);
}

export function daysFromNow(days: number, from: Date = new Date()): Date {
  return hoursFromNow(days * 24, from);
}

/** Whole minutes remaining until `deadline`, floored at zero. */
export function minutesUntil(deadline: Date | string, now: Date = new Date()): number {
  const ms = toDate(deadline).getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.floor(ms / 60000);
}

/** "1 day, 4 hours" / "23 minutes" — for an awaiting-payment countdown. */
export function formatRemaining(deadline: Date | string, now: Date = new Date()): string {
  const minutes = minutesUntil(deadline, now);
  if (minutes === 0) return 'expired';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} day${days === 1 ? '' : 's'}`);
  if (hours > 0) parts.push(`${hours} hour${hours === 1 ? '' : 's'}`);
  if (days === 0 && mins > 0) parts.push(`${mins} minute${mins === 1 ? '' : 's'}`);
  return parts.join(', ');
}
