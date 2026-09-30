'use server';

/**
 * Catalogue management, from the admin desk.
 *
 * Every export here is an HTTP endpoint in its own right. The admin layout
 * guards the *page*; it is not on the code path when someone POSTs an action id
 * they scraped from a page they once had access to. So `requireStaff()` runs at
 * the top of each one, and none of them trusts a single byte of the form body
 * beyond what a schema in `lib/validation.ts` has agreed to.
 *
 * Two things this file deliberately never reads from the form:
 *
 *   - `sku` and `slug`. They are allocated server-side, and `productCreateSchema`
 *     has no field to receive them, so posting them is a no-op rather than a
 *     hijack. An admin cannot type an identifier here any more than a customer
 *     can type an order total.
 *   - any claim about whether a product is safe to delete. `deleteProduct`
 *     re-counts the references itself, inside the transaction, under a row lock.
 *
 * Errors are translated on the way out. `CatalogueError` carries a code, this
 * file turns that code into a sentence, and the sentence is what the admin
 * sees. A `duplicate key value violates unique constraint "products_sku_key"`
 * never reaches a human.
 */

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { actionFailed, actionOk, type ActionState } from '@/lib/action-state';
import { nairaToKobo } from '@/lib/money';
import {
  durationToMinutes,
  inventoryQuantitySchema,
  productCreateSchema,
  productDeliveryOptionSchema,
  productUpdateSchema,
  uuidSchema,
} from '@/lib/validation';
import {
  CatalogueError,
  createProduct,
  deleteProduct,
  removeDeliveryRule,
  setInventoryQuantity,
  setProductStatus,
  updateProduct,
  upsertDeliveryRule,
  type DeliveryRuleInput,
} from '@/server/catalogue-admin';
import { requireStaff, type SessionUser } from '@/server/session';

/* ----------------------------------------------------------------- errors -- */

/**
 * What each failure code says to the person looking at the screen.
 *
 * The admin cannot act on "23505", and showing it leaks the column layout to
 * anyone who gets a session. These sentences name the thing to change instead.
 */
const CATALOGUE_MESSAGES: Record<string, string> = {
  UNKNOWN_CATEGORY: 'Choose a category from the list.',
  INACTIVE_CATEGORY: 'That category is switched off. Pick an active one.',
  UNKNOWN_PRODUCT: 'That product no longer exists.',
  DUPLICATE_STATE: 'There is already a delivery rule for that state.',
  IDENTIFIER_RACE: 'Someone saved a product at the same moment. Try once more.',
  STOCK_BELOW_RESERVED:
    'That is fewer units than are already reserved for open orders. Release those first.',
  PRODUCT_REFERENCED: 'This product is referenced by existing records and cannot be deleted.',
};

/**
 * Runs an action body and converts anything it throws into a readable result.
 *
 * A thrown `CatalogueError` is expected — it is how the server layer reports a
 * rule the admin broke. Anything else is a genuine fault: it is re-thrown to the
 * error boundary and the log rather than flattened into a cheerful message,
 * because a save that failed for an unknown reason must not look like a save
 * that was merely rejected.
 */
async function guard(run: () => Promise<ActionState>): Promise<ActionState> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof CatalogueError) {
      return actionFailed(CATALOGUE_MESSAGES[error.code] ?? 'That change could not be saved.');
    }
    throw error;
  }
}

/** Staff-only, with the same answer for "not signed in" and "not staff". */
async function staffOrNull(): Promise<SessionUser | null> {
  try {
    return await requireStaff();
  } catch {
    return null;
  }
}

const DENIED = 'You do not have permission to manage the catalogue.';

/** The admin table, the storefront listing and the product page all go stale. */
function revalidateCatalogue(slug?: string | null): void {
  revalidatePath('/admin/catalogue');
  revalidatePath('/shop');
  // `/p/<slug>`, which is where a product page actually lives. This said
  // `/shop/<slug>` — a route that does not exist — so the one page an edit is
  // most likely to change was the one page never invalidated, and a renamed or
  // repriced product could keep serving its old copy.
  if (slug) revalidatePath(`/p/${slug}`);
}

/* --------------------------------------------------------------- delivery -- */

/**
 * Reads the repeated delivery rows out of the form.
 *
 * The rows arrive as parallel arrays — `deliveryState[]`, `deliveryFee[]` and so
 * on — because that is what a set of repeated inputs posts, and it keeps the
 * client free to add and remove rows without renumbering anything. Each row is
 * validated on its own so one bad row names itself instead of failing the save
 * with "something is wrong".
 *
 * Duplicate states are caught here as well as by the UNIQUE index, so the admin
 * gets "Kano is listed twice" rather than a constraint name.
 */
function readDeliveryRules(
  formData: FormData,
): { ok: true; rules: DeliveryRuleInput[] } | { ok: false; message: string } {
  const states = formData.getAll('deliveryState');
  const fees = formData.getAll('deliveryFee');
  const units = formData.getAll('deliveryUnit');
  const mins = formData.getAll('deliveryMin');
  const maxes = formData.getAll('deliveryMax');

  const rules: DeliveryRuleInput[] = [];
  const seen = new Set<string>();

  for (let index = 0; index < states.length; index += 1) {
    const parsed = productDeliveryOptionSchema.safeParse({
      state: states[index],
      feeNaira: fees[index],
      unit: units[index],
      minDuration: mins[index],
      maxDuration: maxes[index],
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { ok: false, message: `Delivery row ${index + 1}: ${issue?.message ?? 'is not valid'}` };
    }

    const rule = parsed.data;
    if (seen.has(rule.state)) {
      return { ok: false, message: `${rule.state} is listed twice. Each state gets one rule.` };
    }
    seen.add(rule.state);

    rules.push({
      state: rule.state,
      // The schema's regex bounds this to ten digits and two decimals, which is
      // exactly the range over which `Number()` round-trips a decimal string
      // without loss, so the conversion to integer kobo is exact.
      feeKobo: nairaToKobo(Number(rule.feeNaira)),
      minMinutes: durationToMinutes(rule.minDuration, rule.unit),
      maxMinutes: durationToMinutes(rule.maxDuration, rule.unit),
    });
  }

  return { ok: true, rules };
}

/* ------------------------------------------------------------------ CRUD -- */

/**
 * Creates a product from the "Add product" form.
 *
 * On success this redirects to the new product's edit page, which is where the
 * admin adds media and adjusts anything the create form does not carry. The
 * redirect is outside `guard` on purpose: `redirect()` works by throwing, and
 * catching it here would turn a successful save into "that change could not be
 * saved".
 */
export async function createProductAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const parsed = productCreateSchema.safeParse({
    name: formData.get('name'),
    categoryId: formData.get('categoryId'),
    priceNaira: formData.get('priceNaira'),
    quantity: formData.get('quantity') ?? 0,
    description: formData.get('description') ?? '',
    status: formData.get('status') ?? 'DRAFT',
  });
  if (!parsed.success) {
    return actionFailed(parsed.error.issues[0]?.message ?? 'Check the product details.');
  }

  const delivery = readDeliveryRules(formData);
  if (!delivery.ok) return actionFailed(delivery.message);

  // Images uploaded from the form before the product existed. Each id names a
  // row the upload endpoint already wrote after validating and pinning the
  // bytes, so the only thing to check here is that it looks like one of our
  // ids; `attachProductMedia` then refuses anything that is not a PUBLIC asset.
  const mediaIds = formData
    .getAll('mediaId')
    .map((value) => uuidSchema.safeParse(value))
    .filter((result) => result.success)
    .map((result) => result.data);

  let created: { id: string; slug: string } | null = null;
  const result = await guard(async () => {
    created = await createProduct(actor, { ...parsed.data, delivery: delivery.rules, mediaIds });
    return actionOk('Product created.');
  });

  if (!result.ok || created === null) return result;

  revalidateCatalogue((created as { slug: string }).slug);
  redirect(`/admin/catalogue/${(created as { id: string }).id}?created=1`);
}

/** Saves the edit form. Never writes the SKU; keeps a published slug stable. */
export async function updateProductAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const productId = uuidSchema.safeParse(formData.get('productId'));
  if (!productId.success) return actionFailed('That product no longer exists.');

  const parsed = productUpdateSchema.safeParse({
    name: formData.get('name'),
    categoryId: formData.get('categoryId'),
    priceNaira: formData.get('priceNaira'),
    description: formData.get('description') ?? '',
    status: formData.get('status'),
    specifications: formData.get('specifications') ?? '',
    tags: formData.get('tags') ?? '',
    isFeatured: formData.get('isFeatured'),
    isBestseller: formData.get('isBestseller'),
    isNewArrival: formData.get('isNewArrival'),
    requiresQuote: formData.get('requiresQuote'),
  });
  if (!parsed.success) {
    return actionFailed(parsed.error.issues[0]?.message ?? 'Check the product details.');
  }

  return guard(async () => {
    await updateProduct(actor, productId.data, parsed.data);
    revalidateCatalogue();
    revalidatePath(`/admin/catalogue/${productId.data}`);
    return actionOk('Saved.');
  });
}

/**
 * Publish, unpublish or disable from the table row.
 *
 * Disabling is `ARCHIVED`, which is this schema's disabled state. It is not a
 * cosmetic flag: `priceLines()` filters on `status = 'PUBLISHED'` in SQL, so an
 * archived product cannot be priced, cannot be added to a basket and cannot be
 * ordered, while its order history, media and analytics stay exactly as they
 * were.
 */
export async function setProductStatusAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const productId = uuidSchema.safeParse(formData.get('productId'));
  if (!productId.success) return actionFailed('That product no longer exists.');

  const status = String(formData.get('status') ?? '');
  if (status !== 'DRAFT' && status !== 'PUBLISHED' && status !== 'ARCHIVED') {
    return actionFailed('That is not a status a product can be in.');
  }

  return guard(async () => {
    await setProductStatus(actor, productId.data, status);
    revalidateCatalogue();
    revalidatePath(`/admin/catalogue/${productId.data}`);
    return actionOk(
      status === 'ARCHIVED' ? 'Product disabled.' : status === 'PUBLISHED' ? 'Published.' : 'Moved to draft.',
    );
  });
}

/**
 * Sets stock to an absolute figure.
 *
 * The number is validated before it is used, not clamped into range: silently
 * turning a typo into a plausible stock level is how an admin ends up believing
 * a count that nobody entered. `setInventoryQuantity` then writes the
 * `inventory_movements` row, so the change has an author and a reason.
 */
export async function updateInventoryAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const parsed = inventoryQuantitySchema.safeParse({
    productId: formData.get('productId'),
    quantity: formData.get('quantity'),
  });
  if (!parsed.success) {
    return actionFailed(parsed.error.issues[0]?.message ?? 'Enter a whole number of units.');
  }

  return guard(async () => {
    await setInventoryQuantity(actor, parsed.data.productId, parsed.data.quantity);
    revalidateCatalogue();
    revalidatePath(`/admin/catalogue/${parsed.data.productId}`);
    return actionOk('Stock updated.');
  });
}

/**
 * Permanently deletes a product, if nothing points at it.
 *
 * The browser does not get a vote. `deleteProduct` re-counts order lines, live
 * baskets, reviews, wishlists, stock movements and stock on hand inside the
 * transaction, under `SELECT … FOR UPDATE`, and refuses if any of them is
 * non-zero — so a stale "safe to delete" from a page rendered ten minutes ago
 * cannot talk it into removing a product that has since been bought.
 */
export async function deleteProductAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const productId = uuidSchema.safeParse(formData.get('productId'));
  if (!productId.success) return actionFailed('That product no longer exists.');

  const outcome = await guard(async () => {
    const result = await deleteProduct(actor, productId.data);
    if (!result.deleted) {
      const what = result.references.blocking.map((ref) => REFERENCE_LABELS[ref.kind]).join(', ');
      return actionFailed(
        `${result.name} cannot be permanently deleted — it is referenced by ${what}. Disable it instead.`,
      );
    }
    revalidateCatalogue();
    return actionOk(`${result.name} (${result.sku}) was permanently deleted.`);
  });

  if (!outcome.ok) return outcome;
  redirect('/admin/catalogue?deleted=1');
}

/** Plain-English names for the things that block a deletion. */
const REFERENCE_LABELS: Record<string, string> = {
  order_items: 'past orders',
  cart_items: 'live shopping baskets',
  reviews: 'customer reviews',
  wishlist_items: 'customer wishlists',
  inventory_movements: 'stock history',
  stock_on_hand: 'stock still on the shelf',
  product_variants: 'variants',
  product_media: 'media',
};

/* -------------------------------------------------- delivery rule editing -- */

/** Adds or edits one state's rule on an existing product. */
export async function saveDeliveryRuleAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const productId = uuidSchema.safeParse(formData.get('productId'));
  if (!productId.success) return actionFailed('That product no longer exists.');

  const parsed = productDeliveryOptionSchema.safeParse({
    state: formData.get('deliveryState'),
    feeNaira: formData.get('deliveryFee'),
    unit: formData.get('deliveryUnit'),
    minDuration: formData.get('deliveryMin'),
    maxDuration: formData.get('deliveryMax'),
  });
  if (!parsed.success) {
    return actionFailed(parsed.error.issues[0]?.message ?? 'Check the delivery details.');
  }

  return guard(async () => {
    await upsertDeliveryRule(actor, productId.data, {
      state: parsed.data.state,
      feeKobo: nairaToKobo(Number(parsed.data.feeNaira)),
      minMinutes: durationToMinutes(parsed.data.minDuration, parsed.data.unit),
      maxMinutes: durationToMinutes(parsed.data.maxDuration, parsed.data.unit),
    });
    revalidatePath(`/admin/catalogue/${productId.data}`);
    return actionOk(`Delivery to ${parsed.data.state} saved.`);
  });
}

/** Removes one state's rule, leaving that state to the zone system. */
export async function removeDeliveryRuleAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const productId = uuidSchema.safeParse(formData.get('productId'));
  if (!productId.success) return actionFailed('That product no longer exists.');

  const state = String(formData.get('deliveryState') ?? '').trim();
  if (state === '') return actionFailed('Choose a state to remove.');

  return guard(async () => {
    await removeDeliveryRule(actor, productId.data, state);
    revalidatePath(`/admin/catalogue/${productId.data}`);
    return actionOk(`Delivery rule for ${state} removed.`);
  });
}
