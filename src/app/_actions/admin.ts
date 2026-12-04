'use server';

import { revalidatePath } from 'next/cache';

import { actionFailed, actionOk, type ActionState } from '@/lib/action-state';
import { nairaToKobo } from '@/lib/money';
import { FULFILMENT_STATES, type FulfilmentState } from '@/lib/order-state';
import { adminRefundSchema } from '@/lib/validation';
import { advanceFulfilment } from '@/server/admin-orders';
import { startRefund } from '@/server/refunds';
import { requireStaff, type SessionUser } from '@/server/session';

function isFulfilmentState(value: unknown): value is FulfilmentState {
  return typeof value === 'string' && (FULFILMENT_STATES as readonly string[]).includes(value);
}

function text(value: FormDataEntryValue | null, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed.slice(0, max);
}

/**
 * Move an order along from the desk.
 *
 * `requireStaff()` runs here as well as in the admin layout, and that is not
 * belt-and-braces theatre: a server action is its own HTTP endpoint. Anyone
 * who can read the action id out of a page they once had access to can POST to
 * it directly, and the layout that guards the *page* is not on that code path
 * at all. The guard has to be on the action.
 */
export async function advanceFulfilmentAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let actor: SessionUser;
  try {
    actor = await requireStaff();
  } catch {
    // Deliberately the same answer for "no session" and "not staff", matching
    // `requireStaff` itself: a customer poking at this endpoint learns nothing
    // about whether it exists.
    return actionFailed('This action needs a staff session. Sign in and try again.');
  }

  const orderNumber = text(formData.get('orderNumber'), 40);
  const to = formData.get('to');

  if (orderNumber === null || !isFulfilmentState(to)) {
    return actionFailed('Choose a status to move this order to.');
  }

  const result = await advanceFulfilment({
    orderNumber,
    to,
    actor,
    trackingNumber: text(formData.get('trackingNumber'), 120),
    note: text(formData.get('note'), 500),
  });

  if (!result.ok) return actionFailed(result.message);

  revalidatePath(`/admin/orders/${orderNumber}`);
  revalidatePath('/admin/orders');
  // The customer's own tracking page reads the same row.
  revalidatePath(`/orders/${orderNumber}`);

  if (!result.changed) return actionOk('That order was already at this status.');
  return actionOk(
    result.emailQueued
      ? `Moved to ${result.to}. The customer has been emailed.`
      : `Moved to ${result.to}.`,
  );
}

/**
 * Send money back.
 *
 * The same `requireStaff()` reasoning as above applies with more force here,
 * because this endpoint moves money outward. It is also why the failure
 * message is identical to the one on the fulfilment action: an unauthorised
 * caller must not be able to tell the two endpoints apart, and must not learn
 * that a refund endpoint exists at all.
 *
 * The amount arrives in naira, because that is what the order desk reads off
 * the order, and is converted here with `nairaToKobo` — on the decimal digits,
 * so a ₦1,234.56 refund is 123456 kobo and not a kobo either side. Everything
 * past this line is in kobo.
 */
export async function requestRefundAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let actor: SessionUser;
  try {
    actor = await requireStaff();
  } catch {
    return actionFailed('This action needs a staff session. Sign in and try again.');
  }

  const parsed = adminRefundSchema.safeParse({
    orderNumber: text(formData.get('orderNumber'), 40),
    amountNaira: Number(formData.get('amountNaira')),
    reason: formData.get('reason'),
  });

  if (!parsed.success) {
    return actionFailed(
      parsed.error.issues[0]?.message ?? 'Check the amount and the reason, then try again.',
    );
  }

  let amountKobo: number;
  try {
    amountKobo = nairaToKobo(parsed.data.amountNaira);
  } catch {
    // `nairaToKobo` throws on a figure with more precision than money has —
    // three decimal places, say. The schema cannot see that, so the refusal
    // lands here rather than as an unhandled error inside the refund.
    return actionFailed('Enter an amount in naira and kobo, like 1234.56.');
  }

  const result = await startRefund({
    orderNumber: parsed.data.orderNumber,
    amountKobo,
    reason: parsed.data.reason,
    actor,
  });

  if (!result.ok) return actionFailed(result.message);

  revalidatePath(`/admin/orders/${parsed.data.orderNumber}`);
  revalidatePath('/admin/orders');
  // The customer's own order page shows the refund too.
  revalidatePath(`/orders/${parsed.data.orderNumber}`);

  // `settled` is the honest distinction: Paystack answered success and the money
  // is on its way, or it answered PENDING and the reconciler will keep asking.
  // Saying "refunded" in the second case would be a claim we cannot support.
  return actionOk(
    result.settled
      ? 'Refund sent. The customer has been emailed.'
      : 'Refund submitted to Paystack. It is still pending — this page will show it as refunded once Paystack confirms.',
  );
}
