'use server';

import { redirect } from 'next/navigation';

import { parseAmount } from '@/lib/kitchen';
import { idleKitchenState, type KitchenEnquiryState } from '@/lib/kitchen-state';
import { kitchenEnquirySchema, toFieldErrors } from '@/lib/validation';
import { grantKitchenAccess } from '@/server/kitchen-access';
import { createKitchenRequest } from '@/server/kitchen';
import { currentUser } from '@/server/session';

/**
 * Request a quote for a made-to-measure kitchen.
 *
 * Nothing this form posts can set a price. `kitchen_requests` has `quote_kobo`
 * and `quoted_at` columns, and neither appears in the schema or in the insert —
 * a quote is entered by the showroom after a survey, so a crafted
 * `quote_kobo=1` in the body has nowhere to land.
 *
 * On success this redirects rather than returning, so a refresh on the
 * confirmation page cannot re-post the form. The only states it returns are
 * "here is what to fix" and "something on our side failed".
 */

/** Input names echoed back so a no-JS re-render does not empty the form. */
const ECHOED_FIELDS = [
  'lengthMm',
  'widthMm',
  'heightMm',
  'budgetMinNaira',
  'budgetMaxNaira',
  'contactName',
  'contactPhone',
  'contactEmail',
  'city',
  'notes',
  'layout',
  'style',
  'material',
  'timeline',
  'state',
] as const;

function text(formData: FormData, name: string): string {
  const raw = formData.get(name);
  return typeof raw === 'string' ? raw.trim() : '';
}

/** Read one numeric answer. The parsing itself is `parseAmount`, which is tested. */
function amount(formData: FormData, name: string): number | undefined | 'invalid' {
  return parseAmount(text(formData, name));
}

function optional(value: string): string | undefined {
  return value === '' ? undefined : value;
}

export async function submitKitchenEnquiry(
  _previous: KitchenEnquiryState,
  formData: FormData,
): Promise<KitchenEnquiryState> {
  const values: Record<string, string> = {};
  for (const field of ECHOED_FIELDS) values[field] = text(formData, field);

  const appliances = formData
    .getAll('appliances')
    .filter((entry): entry is string => typeof entry === 'string');

  const base: KitchenEnquiryState = {
    ...idleKitchenState,
    at: Date.now(),
    values,
    appliances,
  };

  const numbers = {
    lengthMm: amount(formData, 'lengthMm'),
    widthMm: amount(formData, 'widthMm'),
    heightMm: amount(formData, 'heightMm'),
    budgetMinNaira: amount(formData, 'budgetMinNaira'),
    budgetMaxNaira: amount(formData, 'budgetMaxNaira'),
  };

  const numberErrors: Record<string, string> = {};
  for (const [field, value] of Object.entries(numbers)) {
    if (value === 'invalid') numberErrors[field] = 'Enter digits only, for example 3200';
  }
  if (Object.keys(numberErrors).length > 0) {
    return {
      ...base,
      message: 'Please check the highlighted measurements.',
      errors: numberErrors,
    };
  }

  // Read from the FormData rather than from `values`: that map exists only to
  // echo the form back, and under `noUncheckedIndexedAccess` every lookup in it
  // is `string | undefined` even though the loop above fills every key.
  const field = (name: string): string => text(formData, name);

  const parsed = kitchenEnquirySchema.safeParse({
    layout: optional(field('layout')),
    lengthMm: numbers.lengthMm,
    widthMm: numbers.widthMm,
    heightMm: numbers.heightMm,
    style: optional(field('style')),
    material: optional(field('material')),
    budgetMinNaira: numbers.budgetMinNaira,
    budgetMaxNaira: numbers.budgetMaxNaira,
    timeline: optional(field('timeline')),
    appliances,
    contactName: field('contactName'),
    contactPhone: field('contactPhone'),
    contactEmail: optional(field('contactEmail')),
    state: optional(field('state')),
    city: field('city'),
    notes: field('notes'),
  });

  if (!parsed.success) {
    const errors: Record<string, string> = {};
    // Keep the first message per field: the form shows one line under a field,
    // and the first issue is the one the customer hits first.
    for (const issue of toFieldErrors(parsed.error)) {
      if (!(issue.field in errors)) errors[issue.field] = issue.message;
    }
    return {
      ...base,
      message: 'Please check the highlighted answers.',
      errors,
    };
  }

  let reference: string;
  try {
    const user = await currentUser();
    const stored = await createKitchenRequest(parsed.data, { userId: user?.id ?? null });
    // Proof that this browser sent it, so the confirmation page can say "we
    // have your request" without trusting the reference in its own URL.
    await grantKitchenAccess(stored.id);
    reference = stored.reference;
  } catch (error) {
    // The customer gets a sentence, not a stack trace; the detail goes to the
    // server log where it is useful. Their answers are still in `values`, so
    // nothing they typed is lost when they try again.
    console.error('kitchen enquiry failed', error);
    return {
      ...base,
      message:
        'We could not save your request just then. Nothing you typed has been lost — please try again.',
    };
  }

  redirect(`/kitchen-design/sent?ref=${encodeURIComponent(reference)}`);
}
