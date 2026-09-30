/**
 * The shape of a stock-keeping unit.
 *
 * The *number* in a SKU is allocated by the database — `allocate_product_sku()`
 * increments a counter row under a lock — and nothing on this side of the wire
 * is allowed to invent one. What lives here is only the formatting: how a
 * department code and a counter value are written down, and how a written SKU
 * is read back apart again.
 *
 * It is a separate module from `taxonomy.ts` (which owns category → department)
 * and from `catalogue-admin.ts` (which owns allocation) so that the create form
 * can render a live preview in the browser without importing a server module.
 */

/** Every SKU this system issues starts with the house code. */
export const SKU_NAMESPACE = 'UK';

/**
 * Four digits, matching every SKU already in the catalogue.
 *
 * Past 9999 the number widens rather than wrapping. A wider SKU is a cosmetic
 * problem; a reused one is a correctness problem, and the counter never goes
 * backwards.
 */
export const SKU_DIGITS = 4;

/** `('FUR', 6)` → `'UK-FUR-0006'`. Mirrors `allocate_product_sku()` exactly. */
export function formatSku(prefix: string, value: number): string {
  return `${SKU_NAMESPACE}-${prefix}-${String(value).padStart(SKU_DIGITS, '0')}`;
}

export type ParsedSku = { prefix: string; value: number };

/**
 * Reads a SKU back into its parts, or null if it is not one of ours.
 *
 * Used by tests and by anything that needs to group by department without a
 * round trip. Deliberately strict: a near-miss is a different identifier, not a
 * sloppy version of this one.
 */
export function parseSku(sku: string): ParsedSku | null {
  const match = /^UK-([A-Z]{2,4})-(\d{4,})$/.exec(sku.trim());
  if (!match) return null;
  return { prefix: match[1]!, value: Number(match[2]) };
}
