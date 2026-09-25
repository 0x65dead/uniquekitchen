/**
 * How the custom-kitchen enquiry is written for a customer.
 *
 * The option lists live here and `validation.ts` imports them, the same way it
 * imports `NIGERIAN_STATES` from `taxonomy.ts`: vocabulary first, then the
 * schema that accepts it. Each label map is typed `Record<(typeof
 * KITCHEN_X)[number], …>`, so adding a value without labelling it here fails
 * `tsc` rather than rendering `MDF_GLOSS` at a customer.
 *
 * KEEP THIS MODULE FREE OF `zod`. It is imported by the enquiry form, which is
 * a client component, so anything reachable from here is downloaded by every
 * customer who opens the page. Importing `validation.ts` for these four arrays
 * put 13 kB gzipped of schema library on the phone of someone on 4G, and
 * `/kitchen-design` was the only route in the app that paid it.
 *
 * Nothing here states a price, a lead time, a discount or a delivery promise.
 * Every one of those depends on a measured survey and is set per job by the
 * showroom, so the page asks for the enquiry and promises only a call back.
 * See DECISIONS D10.
 */

export const KITCHEN_LAYOUTS = ['STRAIGHT', 'L_SHAPE', 'U_SHAPE', 'ISLAND', 'GALLEY', 'CUSTOM'] as const;
export const KITCHEN_STYLES = ['MODERN', 'CLASSIC', 'LUXURY', 'MINIMAL', 'RUSTIC', 'CUSTOM'] as const;
export const KITCHEN_MATERIALS = [
  'MDF_GLOSS',
  'MDF_MATTE',
  'SOLID_WOOD',
  'PLYWOOD',
  'ACRYLIC',
  'LAMINATE',
  'UNDECIDED',
] as const;
export const KITCHEN_TIMELINES = ['ASAP', 'ONE_TO_THREE_MONTHS', 'THREE_TO_SIX_MONTHS', 'PLANNING'] as const;

export type KitchenLayout = (typeof KITCHEN_LAYOUTS)[number];
export type KitchenStyle = (typeof KITCHEN_STYLES)[number];
export type KitchenMaterial = (typeof KITCHEN_MATERIALS)[number];
export type KitchenTimeline = (typeof KITCHEN_TIMELINES)[number];

export interface Choice<V extends string> {
  value: V;
  label: string;
  /** One line under the label. Describes the option; never sells it. */
  hint: string;
}

/**
 * Build an option list from the schema's own array, so the order a customer
 * sees is the order the schema declares and neither can drift from the other.
 */
function choices<V extends string>(
  values: readonly V[],
  copy: Record<V, { label: string; hint: string }>,
): readonly Choice<V>[] {
  return values.map((value) => ({ value, ...copy[value] }));
}

export const LAYOUT_CHOICES = choices(KITCHEN_LAYOUTS, {
  STRAIGHT: { label: 'Straight run', hint: 'One wall of units.' },
  L_SHAPE: { label: 'L-shaped', hint: 'Two walls meeting at a corner.' },
  U_SHAPE: { label: 'U-shaped', hint: 'Three walls, the most worktop.' },
  ISLAND: { label: 'With an island', hint: 'A free-standing block in the middle.' },
  GALLEY: { label: 'Galley', hint: 'Two facing runs with a walkway between.' },
  CUSTOM: { label: 'Something else', hint: 'Describe it lower down.' },
});

export const STYLE_CHOICES = choices(KITCHEN_STYLES, {
  MODERN: { label: 'Modern', hint: 'Flat doors, slim or hidden handles.' },
  CLASSIC: { label: 'Classic', hint: 'Panelled doors, traditional detail.' },
  LUXURY: { label: 'Luxury', hint: 'Statement finishes, heavier detailing.' },
  MINIMAL: { label: 'Minimal', hint: 'Plain fronts, as little on show as possible.' },
  RUSTIC: { label: 'Rustic', hint: 'Warm timber, a hand-made feel.' },
  CUSTOM: { label: 'Not sure yet', hint: 'Our designer can suggest options.' },
});

export const MATERIAL_CHOICES = choices(KITCHEN_MATERIALS, {
  MDF_GLOSS: { label: 'MDF, gloss', hint: 'Reflective, wipes clean.' },
  MDF_MATTE: { label: 'MDF, matte', hint: 'Flat finish, hides fingerprints.' },
  SOLID_WOOD: { label: 'Solid wood', hint: 'Natural grain throughout.' },
  PLYWOOD: { label: 'Plywood', hint: 'Layered timber, visible edge.' },
  ACRYLIC: { label: 'Acrylic', hint: 'High shine, seamless fronts.' },
  LAMINATE: { label: 'Laminate', hint: 'Printed surface over board.' },
  UNDECIDED: { label: 'I would like advice', hint: 'We will talk it through.' },
});

export const TIMELINE_CHOICES = choices(KITCHEN_TIMELINES, {
  ASAP: { label: 'As soon as possible', hint: '' },
  ONE_TO_THREE_MONTHS: { label: 'In 1 to 3 months', hint: '' },
  THREE_TO_SIX_MONTHS: { label: 'In 3 to 6 months', hint: '' },
  PLANNING: { label: 'Just planning for now', hint: '' },
});

/**
 * Appliances the design has to leave space for.
 *
 * The schema takes free strings rather than an enum, so this list is a
 * convenience, not a constraint — "Something else" is covered by the notes
 * field. Each stays inside the schema's 60-character limit.
 */
export const APPLIANCE_CHOICES = [
  'Oven',
  'Hob',
  'Extractor hood',
  'Fridge or freezer',
  'Microwave',
  'Dishwasher',
  'Washing machine',
  'Water dispenser',
] as const;

/**
 * Read a measurement or a money amount typed into a form.
 *
 * Commas and spaces are stripped before parsing, because "2,000,000" and
 * "3 200" are how these numbers are actually typed and rejecting them would be
 * pedantry. Anything else non-numeric returns `invalid`, so the field can be
 * given a sentence a customer can act on rather than Zod's "expected number,
 * received nan". An empty field returns `undefined`: every one of these
 * questions is optional.
 *
 * Lives here rather than beside the action because a `'use server'` module may
 * only export async functions, and this needs to be callable from a test.
 */
export function parseAmount(raw: string): number | undefined | 'invalid' {
  const digits = raw.trim().replace(/[\s,]/g, '');
  if (digits === '') return undefined;
  if (!/^\d+$/.test(digits)) return 'invalid';
  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : 'invalid';
}

/** Labels for a stored value, for the admin list and any echo back to a customer. */
export function labelFor<V extends string>(
  list: readonly Choice<V>[],
  value: string | null | undefined,
): string | null {
  return list.find((choice) => choice.value === value)?.label ?? null;
}
