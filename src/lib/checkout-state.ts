/**
 * What the checkout form and its server action pass back and forth.
 *
 * This lives in `lib` rather than beside the action for the reason spelled out
 * in `action-state.ts`: a `'use server'` module may export only async
 * functions, and an initial state is a value. Both sides import it from here.
 *
 * Two fields exist purely so the page survives without JavaScript. `values`
 * echoes what was submitted, because a server-rendered response repopulates
 * uncontrolled inputs from `defaultValue` and an input whose value was not
 * echoed comes back empty — on a form this long that is the difference between
 * "fix one field" and "type your address again". `errors` is keyed by the
 * form's own input names, so a field can look up its own message without the
 * component knowing anything about Zod paths.
 */

/**
 * The money, as the customer is about to be asked to pay it.
 *
 * Every figure here is computed on the server from the catalogue, the
 * promotion table and the delivery zones. Nothing in the checkout form can
 * propose an amount, and nothing here is sent back up when the order is
 * placed — the order re-derives all of it. This is a view, not an input.
 */
export interface CheckoutSummary {
  itemCount: number;
  subtotalKobo: number;
  /** Everything taken off: sale prices plus any promotion. */
  discountKobo: number;
  promotionDiscountKobo: number;
  deliveryKobo: number;
  taxKobo: number;
  taxLabel: string | null;
  /** Tax already inside the displayed prices. Shown as a note, never added. */
  taxIncludedKobo: number;
  totalKobo: number;
  /**
   * False until a state has been chosen, and also when no zone covers the one
   * that was. The total is still arithmetically right; it simply carries no
   * delivery yet, and the summary has to say so rather than imply free.
   */
  deliveryConfigured: boolean;
  deliveryZoneName: string | null;
  /** Set when the zone's threshold waived the fee. */
  deliveryFreeReason: string | null;
  minDays: number | null;
  maxDays: number | null;
  /** Delivery is confirmed separately after checkout. */
  deliveryWindow: string | null;
  /** The code actually applied, not the one typed. */
  appliedPromotionCode: string | null;
  /** Why a typed code was not applied. Null when none was typed or it worked. */
  promotionMessage: string | null;
}

export interface CheckoutState {
  ok: boolean;
  /** Empty until something has been submitted. Shown in the form's status row. */
  message: string;
  at: number | null;
  /** Input name → message. See the note above on why it is keyed that way. */
  errors: Record<string, string>;
  values: Record<string, string>;
  summary: CheckoutSummary;
}

export function emptySummary(subtotalKobo: number, itemCount: number): CheckoutSummary {
  return {
    itemCount,
    subtotalKobo,
    discountKobo: 0,
    promotionDiscountKobo: 0,
    deliveryKobo: 0,
    taxKobo: 0,
    taxLabel: null,
    taxIncludedKobo: 0,
    totalKobo: subtotalKobo,
    deliveryConfigured: false,
    deliveryZoneName: null,
    deliveryFreeReason: null,
    minDays: null,
    maxDays: null,
    deliveryWindow: null,
    appliedPromotionCode: null,
    promotionMessage: null,
  };
}

export function idleCheckoutState(summary: CheckoutSummary): CheckoutState {
  return { ok: true, message: '', at: null, errors: {}, values: {}, summary };
}
