'use server';

import { revalidatePath } from 'next/cache';

import { adminKitchenStatusSchema, uuidSchema } from '@/lib/validation';
import { nairaToKobo } from '@/lib/money';
import { withTransaction } from '@/lib/db';
import { requireStaff } from '@/server/session';

const ORDERED = [
  'NEW',
  'CONTACTED',
  'MEASURING',
  'DESIGNING',
  'QUOTED',
  'NEGOTIATING',
  'APPROVED',
  'IN_PRODUCTION',
  'INSTALLATION',
  'COMPLETED',
  'CANCELLED',
] as const;

const TERMINAL = new Set(['COMPLETED', 'CANCELLED']);

function canTransition(from: string, to: string): boolean {
  if (from === to) return true;
  if (TERMINAL.has(from)) return false;
  if (to === 'CANCELLED') return true;
  const fromIndex = ORDERED.indexOf(from as (typeof ORDERED)[number]);
  const toIndex = ORDERED.indexOf(to as (typeof ORDERED)[number]);
  return fromIndex >= 0 && toIndex === fromIndex + 1;
}

/**
 * Staff-only kitchen enquiry update.
 *
 * Status, quote and notes are validated server-side. The status transition is
 * monotonic except for cancellation, so an old browser tab cannot silently
 * move a completed enquiry backwards. Notes and status changes are written
 * together with an audit event.
 */
export async function updateKitchenStatusAction(formData: FormData): Promise<void> {
  const actor = await requireStaff();

  const id = uuidSchema.safeParse(formData.get('id'));
  if (!id.success) throw new Error('That kitchen request no longer exists.');

  const parsed = adminKitchenStatusSchema.safeParse({
    status: formData.get('status'),
    quoteNaira: formData.get('quoteNaira') || undefined,
    note: formData.get('note') || undefined,
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Invalid kitchen update.');

  await withTransaction(async (tx) => {
    const current = await tx.queryMaybe<{ status: string; quote_kobo: string | null }>(
      'SELECT status, quote_kobo::text AS quote_kobo FROM kitchen_requests WHERE id = $1 FOR UPDATE',
      [id.data],
    );
    if (!current) throw new Error('That kitchen request no longer exists.');
    if (!canTransition(current.status, parsed.data.status)) {
      throw new Error(`A kitchen request cannot move from ${current.status} to ${parsed.data.status}.`);
    }

    const quoteKobo =
      parsed.data.quoteNaira === undefined ? current.quote_kobo : nairaToKobo(parsed.data.quoteNaira);

    await tx.query(
      `UPDATE kitchen_requests
          SET status = $1,
              quote_kobo = $2,
              quoted_at = CASE WHEN $2 IS NULL THEN quoted_at WHEN quoted_at IS NULL THEN now() ELSE quoted_at END,
              updated_at = now()
        WHERE id = $3`,
      [parsed.data.status, quoteKobo, id.data],
    );

    if (parsed.data.note) {
      await tx.query(
        `INSERT INTO kitchen_request_notes (kitchen_request_id, author_id, body)
         VALUES ($1, $2, $3)`,
        [id.data, actor.id, parsed.data.note],
      );
    }

    await tx.query(
      `INSERT INTO audit_logs (actor_id, actor_email, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, 'kitchen_request', $4, $5::jsonb)`,
      [
        actor.id,
        actor.email,
        'KITCHEN_REQUEST_UPDATED',
        id.data,
        JSON.stringify({
          fromStatus: current.status,
          toStatus: parsed.data.status,
          quoteChanged: parsed.data.quoteNaira !== undefined,
          noteAdded: Boolean(parsed.data.note),
        }),
      ],
    );
  });

  revalidatePath('/admin/kitchen');
}
