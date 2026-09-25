/**
 * What the kitchen-enquiry form and its server action pass back and forth.
 *
 * It lives in `lib` for the same reason `checkout-state.ts` does: a
 * `'use server'` module may export only async functions, and an initial state
 * is a value. Both sides import it from here.
 *
 * `values` echoes what was submitted so a no-JS re-render does not empty a long
 * form, and `errors` is keyed by the form's own input names so a field can look
 * up its own message without knowing anything about Zod paths.
 *
 * There is no `ok: true` state and no reference field, because a stored enquiry
 * never returns here — the action redirects to `/kitchen-design/sent`, so a
 * refresh after submitting cannot post the form a second time. This state is
 * only ever "nothing submitted yet" or "here is what to fix".
 */

export interface KitchenEnquiryState {
  /** Empty until something has been submitted. Shown in the form's status row. */
  message: string;
  /** Null until the first submission; changes on every one, so effects can key on it. */
  at: number | null;
  /** Input name → message. See the note above on why it is keyed that way. */
  errors: Record<string, string>;
  values: Record<string, string>;
  /** Echoed separately because a checkbox group posts many values under one name. */
  appliances: string[];
}

export const idleKitchenState: KitchenEnquiryState = {
  message: '',
  at: null,
  errors: {},
  values: {},
  appliances: [],
};
