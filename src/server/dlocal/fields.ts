/**
 * Zod field helpers shared by every dLocal response schema.
 *
 * These live in their own module because dLocal's optionality is inconsistent
 * in ways that are easy to get subtly wrong twice. A second copy of
 * `optionalText` that forgot to tolerate an explicit `null` would not fail a
 * typecheck or a lint — it would fail on one real notification, months later,
 * inside a webhook, which is the worst place for a schema to throw.
 */

import { z } from 'zod';

/**
 * `status_code` comes back as a string in payment responses (`"200"`) and as a
 * number in refund responses (`200`). Normalised to a string so one column can
 * hold both without the caller having to know which endpoint it came from.
 */
export const statusCode = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => (value === undefined || value === null ? null : String(value)));

/**
 * An optional string that tolerates an explicit `null`.
 *
 * dLocal omits most absent fields, but not all of them — a REDIRECT payment
 * that has already been paid comes back with `redirect_url: null` rather than
 * with the key missing. A schema that accepted only `undefined` would throw on
 * a perfectly ordinary notification, and a webhook that throws is a payment
 * that never gets recorded.
 */
export const optionalText = z
  .string()
  .nullish()
  .transform((value) => value ?? undefined);

/** The same tolerance for the object-shaped optional fields. */
export const optionalRecord = z
  .record(z.string(), z.unknown())
  .nullish()
  .transform((value) => value ?? undefined);

/**
 * Timestamps are returned in at least three different shapes across dLocal's
 * own examples — `2018-02-15T15:14:52-00:00`, `2018-12-26T20:37:20.000+0000`,
 * and one that is simply malformed. They are kept as received and never parsed
 * into a `Date` here; our own `created_at` is the timestamp we order by.
 */
export const providerDate = z
  .string()
  .nullish()
  .transform((value) => value ?? undefined);
