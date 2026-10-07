'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { emptySummary, type CheckoutState, type CheckoutSummary } from '@/lib/checkout-state';
import { checkoutQuoteSchema, checkoutSchema, toFieldErrors } from '@/lib/validation';
import { saveAddress } from '@/server/addresses';
import { getCart } from '@/server/cart';
import { drainEmailsAfterResponse } from '@/server/email-drain';
import { summariseCart } from '@/server/checkout';
import { grantOrderAccess } from '@/server/order-access';
import { createOrder } from '@/server/orders';
import { cartOwner, currentUser, ownerKey } from '@/server/session';

/**
 * Checkout.
 *
 * One action serving two intents, because both need exactly the same thing:
 * the cart re-read and re-priced on the server. `quote` re-renders the total
 * when the delivery state or the promo code changes; `place` does that too and
 * then creates the order.
 *
 * Nothing the form posts can influence a price. There is no field for a total,
 * a discount or a delivery fee — `createOrder` derives the item, promotion and
 * tax amounts server-side, while delivery is confirmed separately after checkout — and the summary this
 * returns is a view of that calculation, never an input to it.
 *
 * The order is created before any payment is attempted, so the customer leaves
 * with a real `UK-DDMMYYYY-N` number whether or not the payment that follows
 * succeeds.
 */

/** Input names echoed back so a no-JS re-render does not empty the form. */
const ECHOED_FIELDS = [
  'contactName',
  'contactEmail',
  'contactPhone',
  'deliveryAddress.fullName',
  'deliveryAddress.phone',
  'deliveryAddress.street',
  'deliveryAddress.area',
  'deliveryAddress.city',
  'deliveryAddress.state',
  'deliveryAddress.postalCode',
  'promoCode',
  'notes',
] as const;

function text(formData: FormData, name: string): string {
  const raw = formData.get(name);
  return typeof raw === 'string' ? raw : '';
}

function readValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of ECHOED_FIELDS) values[field] = text(formData, field);
  // A checkbox posts nothing at all when it is clear, so presence is the value.
  if (formData.get('saveAddress') !== null) values.saveAddress = 'on';
  return values;
}

/**
 * Zod reports `deliveryAddress.state`; so does the input that produced it.
 * Keeping the form's names identical to the schema's paths is what lets a
 * field look up its own error without a translation table.
 */
function fieldErrors(issues: { field: string; message: string }[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    // First message per field. A field with two problems has one fix to show.
    if (!(issue.field in errors)) errors[issue.field] = issue.message;
  }
  return errors;
}

function failed(
  message: string,
  values: Record<string, string>,
  summary: CheckoutSummary,
  errors: Record<string, string> = {},
): CheckoutState {
  return { ok: false, message, at: Date.now(), errors, values, summary };
}

export async function checkoutAction(
  _previous: CheckoutState,
  formData: FormData,
): Promise<CheckoutState> {
  const values = readValues(formData);
  const placing = text(formData, 'intent') === 'place';

  const [owner, user] = await Promise.all([cartOwner(), currentUser()]);
  const userId = user?.id ?? null;
  const cart = await getCart(owner);

  // The state and code the summary is priced against, whatever else on the
  // form turns out to be wrong. A customer correcting their phone number
  // should not watch the order total change while they do it.
  const quoteInput = checkoutQuoteSchema.safeParse({
    state: text(formData, 'deliveryAddress.state'),
    promoCode: text(formData, 'promoCode'),
  });
  const summary = quoteInput.success
    ? await summariseCart(cart, {
        state: quoteInput.data.state || null,
        promoCode: quoteInput.data.promoCode || null,
        userId,
      })
    : emptySummary(cart.subtotalKobo, cart.itemCount);

  if (!placing) {
    if (!quoteInput.success) {
      return failed(
        'Check your delivery state and promo code.',
        values,
        summary,
        fieldErrors(toFieldErrors(quoteInput.error).map((issue) => ({
          ...issue,
          field: issue.field === 'state' ? 'deliveryAddress.state' : issue.field,
        }))),
      );
    }
    return { ok: true, message: '', at: Date.now(), errors: {}, values, summary };
  }

  const parsed = checkoutSchema.safeParse({
    contactName: text(formData, 'contactName'),
    contactEmail: text(formData, 'contactEmail'),
    contactPhone: text(formData, 'contactPhone'),
    deliveryAddress: {
      fullName: text(formData, 'deliveryAddress.fullName'),
      phone: text(formData, 'deliveryAddress.phone'),
      street: text(formData, 'deliveryAddress.street'),
      area: text(formData, 'deliveryAddress.area'),
      city: text(formData, 'deliveryAddress.city'),
      state: text(formData, 'deliveryAddress.state'),
      postalCode: text(formData, 'deliveryAddress.postalCode'),
      country: 'NG',
    },
    saveAddress: formData.get('saveAddress') !== null,
    promoCode: text(formData, 'promoCode'),
    notes: text(formData, 'notes'),
    idempotencyKey: text(formData, 'idempotencyKey'),
  });

  if (!parsed.success) {
    return failed(
      'Check the highlighted fields and try again.',
      values,
      summary,
      fieldErrors(toFieldErrors(parsed.error)),
    );
  }

  if (cart.cartId === null || cart.lines.length === 0) {
    return failed('Your cart is empty.', values, summary);
  }

  const result = await createOrder({
    cartId: cart.cartId,
    userId,
    ownerKey: ownerKey(owner),
    contactName: parsed.data.contactName,
    contactEmail: parsed.data.contactEmail,
    contactPhone: parsed.data.contactPhone,
    deliveryAddress: parsed.data.deliveryAddress,
    promoCode: parsed.data.promoCode || null,
    notes: parsed.data.notes || null,
    idempotencyKey: parsed.data.idempotencyKey,
  });

  if (!result.ok) {
    // Re-read: a refusal usually means the cart changed under the customer,
    // and the summary they are looking at is now the stale reason why.
    const fresh = await getCart(owner);
    return failed(
      result.message,
      values,
      await summariseCart(fresh, {
        state: parsed.data.deliveryAddress.state,
        promoCode: parsed.data.promoCode || null,
        userId,
      }),
    );
  }

  await grantOrderAccess(result.order.id);

  if (parsed.data.saveAddress && userId !== null) {
    try {
      await saveAddress(userId, parsed.data.deliveryAddress);
    } catch (error) {
      // The order is already placed and paid-for-ness does not depend on the
      // address book. Failing the checkout over a convenience feature would
      // be a far worse outcome than a customer retyping it next time.
      console.error(`could not save address for order ${result.order.orderNumber}`, error);
    }
  }

  // `createOrder` queued the confirmation inside its own transaction. Send it
  // once this action's response is out — the customer is being redirected to
  // their order page and must not wait on an SMTP handshake to get there.
  drainEmailsAfterResponse();

  // The cart is empty now, and its count is in the header on every page.
  revalidatePath('/', 'layout');
  redirect(`/orders/${result.order.orderNumber}`);
}
