'use server';

import { revalidatePath } from 'next/cache';

import { actionFailed, type ActionState } from '@/lib/action-state';
import { isProduction } from '@/lib/config';
import { addToCartSchema, updateCartItemSchema, uuidSchema } from '@/lib/validation';
import { addToCart, removeCartItem, updateCartItem, type CartResult } from '@/server/cart';
import {
  cartOwner,
  newGuestCartToken,
  setGuestCartCookie,
  type CartOwner,
} from '@/server/session';

/**
 * Cart mutations.
 *
 * Every action re-derives the owner from the session cookie. None of them
 * accepts a cart id, a price or a line total from the form — the only things a
 * shopper can send are which product, which variant and how many, and all
 * three are validated before they reach SQL. A tampered price field would have
 * nowhere to land: `cart_items` has no price column.
 */

/**
 * The owner to write as, minting a guest token when there is not one yet.
 *
 * `cartOwner()` reports a guest with no cookie as `cartToken: null`, and
 * inserting a cart with a null session id would create a row nobody can ever
 * find again. Cookies can only be set from an action or a route handler, so
 * this is the right place to do it.
 */
async function ownerForWrite(): Promise<CartOwner> {
  const owner = await cartOwner();
  if (owner.kind === 'user' || owner.cartToken) return owner;

  const token = newGuestCartToken();
  // Secure in production; a plain-HTTP dev server would silently drop it.
  await setGuestCartCookie(token, isProduction());
  return { kind: 'guest', cartToken: token };
}

/** Cart totals appear in the header and tap bar on every page. */
function revalidateCartSurfaces(): void {
  revalidatePath('/', 'layout');
}

function toState(result: CartResult, success: string): ActionState {
  return {
    ok: result.ok,
    message: result.ok ? success : result.message,
    at: Date.now(),
  };
}

export async function addToCartAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = addToCartSchema.safeParse({
    productId: formData.get('productId'),
    // An empty string is what a `<select>` with no variant chosen posts.
    variantId: formData.get('variantId') || null,
    quantity: Number(formData.get('quantity') ?? 1),
  });

  if (!parsed.success) {
    return actionFailed(parsed.error.issues[0]?.message ?? 'Check the quantity and try again');
  }

  const result = await addToCart(await ownerForWrite(), parsed.data);
  if (result.ok) revalidateCartSurfaces();

  return toState(result, 'Added to your cart');
}

export async function updateCartItemAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = updateCartItemSchema.safeParse({
    itemId: formData.get('itemId'),
    quantity: Number(formData.get('quantity') ?? 0),
  });

  if (!parsed.success) {
    return actionFailed(parsed.error.issues[0]?.message ?? 'That quantity is not valid');
  }

  const result = await updateCartItem(
    await cartOwner(),
    parsed.data.itemId,
    parsed.data.quantity,
  );
  if (result.ok) revalidateCartSurfaces();

  return toState(result, parsed.data.quantity === 0 ? 'Item removed' : 'Cart updated');
}

export async function removeCartItemAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const itemId = uuidSchema.safeParse(formData.get('itemId'));
  if (!itemId.success) return actionFailed('That item is no longer in your cart');

  const result = await removeCartItem(await cartOwner(), itemId.data);
  if (result.ok) revalidateCartSurfaces();

  return toState(result, 'Item removed');
}
