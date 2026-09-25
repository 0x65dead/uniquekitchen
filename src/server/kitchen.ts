/**
 * Storing a custom-kitchen enquiry — server only.
 *
 * `kitchen_requests`, `kitchen_request_media` and `kitchen_request_notes`
 * already existed in `0001_init.sql`; so did the `KQ` half of the reference
 * allocator. Nothing here needed a migration — this module is the code that was
 * missing between them.
 *
 * Two things are worth reading before changing this file.
 *
 * **Double submission.** A customer on a slow connection taps "Send" twice, or
 * presses back and re-submits. Checkout solves that with a reservation row in
 * `checkout_attempts`; an enquiry has no such table and does not warrant one.
 * Instead every insert takes `pg_advisory_xact_lock` on the caller's phone
 * number first, so two concurrent submissions from the same phone serialise,
 * and the second then *sees* the first and returns its reference rather than
 * allocating a second one. A plain look-before-insert would not do: two
 * transactions would both read "no recent enquiry" before either committed.
 * The lock is transaction-scoped, so it is released on commit or rollback
 * without any cleanup path.
 *
 * **Four answers have no column.** The schema in `validation.ts` accepts
 * `timeline`, `appliances`, `state` and `city`; the 2024 table has nowhere to
 * put them. They are written into `notes` under a labelled preamble instead of
 * being dropped, because a customer who types an answer should not have it
 * silently discarded, and the showroom reads `notes` anyway. Phase 4 replaces
 * this data model wholesale for the Design Studio, so adding four columns the
 * Studio will not keep would be churn. See DECISIONS D10.
 */

import { queryMaybe, withTransaction, type Tx } from '@/lib/db';
import { KITCHEN_PREFIX } from '@/lib/order-number';
import type { KitchenEnquiryInput } from '@/lib/validation';
import {
  LAYOUT_CHOICES,
  MATERIAL_CHOICES,
  STYLE_CHOICES,
  TIMELINE_CHOICES,
  labelFor,
} from '@/lib/kitchen';

import { allocateReference } from './order-number';

/** Kobo per naira. The database stores every amount in kobo. */
const KOBO = 100;

/**
 * How long after an enquiry a second one from the same phone is treated as the
 * same enquiry. Long enough to cover a retry on a stalled connection, short
 * enough that somebody enquiring about a second property still gets a second
 * reference.
 */
const DUPLICATE_WINDOW = '15 minutes';

export interface StoredKitchenRequest {
  id: string;
  reference: string;
  /**
   * True when this returned an enquiry that already existed rather than
   * creating one. The page says "we already have this" instead of implying a
   * second request was filed.
   */
  reused: boolean;
}

/**
 * Compose the answers that have no column of their own into `notes`.
 *
 * Labelled one per line, customer's own words last, so it reads as a message
 * rather than as a serialised blob. Returns null when there is nothing at all
 * to say, which leaves the column null rather than storing an empty string.
 */
export function composeNotes(input: KitchenEnquiryInput): string | null {
  const lines: string[] = [];

  const timeline = labelFor(TIMELINE_CHOICES, input.timeline);
  if (timeline) lines.push(`Timeline: ${timeline}`);

  if (input.appliances.length > 0) {
    lines.push(`Appliances to allow for: ${input.appliances.join(', ')}`);
  }

  const place = [input.city, input.state].filter((part) => part && part.length > 0).join(', ');
  if (place) lines.push(`Where: ${place}`);

  const own = input.notes?.trim();
  if (own) {
    if (lines.length > 0) lines.push('');
    lines.push(own);
  }

  return lines.length > 0 ? lines.join('\n') : null;
}

/** The parts of an enquiry a customer may be shown again. Never the notes. */
export interface KitchenRequestSummary {
  id: string;
  userId: string | null;
  reference: string;
  layoutLabel: string | null;
  styleLabel: string | null;
  materialLabel: string | null;
}

async function findRecent(tx: Tx, phone: string, layout: string): Promise<StoredKitchenRequest | null> {
  const row = await tx.queryMaybe<{ id: string; reference: string }>(
    `SELECT id, reference
       FROM kitchen_requests
      WHERE contact_phone = $1
        AND layout = $2
        AND created_at > now() - interval '${DUPLICATE_WINDOW}'
      ORDER BY created_at DESC
      LIMIT 1`,
    [phone, layout],
  );
  return row ? { id: row.id, reference: row.reference, reused: true } : null;
}

/**
 * Store an enquiry and return its `KQ-DDMMYYYY-N` reference.
 *
 * `userId` attaches the enquiry to an account when there is a session, and is
 * null for the guest case — which is the normal one, since the service is
 * offered without an account.
 */
export async function createKitchenRequest(
  input: KitchenEnquiryInput,
  options: { userId?: string | null; at?: Date } = {},
): Promise<StoredKitchenRequest> {
  const { userId = null, at } = options;

  return withTransaction(async (tx) => {
    // Serialise concurrent submissions from the same phone. See the file note.
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.contactPhone]);

    const existing = await findRecent(tx, input.contactPhone, input.layout);
    if (existing) return existing;

    const reference = await allocateReference(tx, KITCHEN_PREFIX, at);

    const row = await tx.queryOne<{ id: string }>(
      `INSERT INTO kitchen_requests (
         reference, user_id, contact_name, contact_phone, contact_email,
         layout, length_mm, width_mm, height_mm, style, material,
         budget_min_kobo, budget_max_kobo, notes
       ) VALUES (
         $1, $2, $3, $4, NULLIF($5, ''),
         $6, $7, $8, $9, $10, $11,
         $12, $13, $14
       )
       RETURNING id`,
      [
        reference.value,
        userId,
        input.contactName,
        input.contactPhone,
        input.contactEmail ?? '',
        input.layout,
        input.lengthMm ?? null,
        input.widthMm ?? null,
        input.heightMm ?? null,
        input.style ?? null,
        input.material ?? null,
        input.budgetMinNaira === undefined ? null : input.budgetMinNaira * KOBO,
        input.budgetMaxNaira === undefined ? null : input.budgetMaxNaira * KOBO,
        composeNotes(input),
      ],
    );

    return { id: row.id, reference: reference.value, reused: false };
  });
}

/**
 * Read back the non-sensitive summary of an enquiry.
 *
 * Used by the confirmation page so it can show what was asked for rather than
 * only the reference. Deliberately does not return the phone, email, notes or
 * budget: the reference travels in a URL, and a URL is shared, logged and
 * pasted. Anything in here is something a customer would not mind a colleague
 * reading over their shoulder.
 */
export async function kitchenRequestSummary(reference: string): Promise<KitchenRequestSummary | null> {
  const row = await queryMaybe<{
    id: string;
    user_id: string | null;
    reference: string;
    layout: string;
    style: string | null;
    material: string | null;
  }>(
    'SELECT id, user_id, reference, layout, style, material FROM kitchen_requests WHERE reference = $1',
    [reference],
  );
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    reference: row.reference,
    layoutLabel: labelFor(LAYOUT_CHOICES, row.layout),
    styleLabel: labelFor(STYLE_CHOICES, row.style),
    materialLabel: labelFor(MATERIAL_CHOICES, row.material),
  };
}
