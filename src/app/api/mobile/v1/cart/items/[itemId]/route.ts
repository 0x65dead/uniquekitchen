import { z } from 'zod';

import { removeCartItem, updateCartItem } from '@/server/cart';
import { cartOwner } from '@/server/session';
import { apiError, apiOk, readJson, serialiseCart } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Zero removes the line, which is what a stepper pressed down to 0 means. */
const quantityBody = z.object({ quantity: z.number().int().min(0).max(99) });

/**
 * Set a line's quantity.
 *
 * The item id is scoped to the caller's own cart inside the UPDATE, so passing
 * somebody else's item id changes nothing rather than editing their cart. That
 * is why no ownership check appears here: it is in the SQL, where it cannot be
 * forgotten by a new caller.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ itemId: string }> },
) {
  const { itemId } = await params;
  const parsed = await readJson(request, quantityBody);
  if (!parsed.ok) return apiError('BAD_REQUEST', 'That quantity could not be read.');

  const result = await updateCartItem(await cartOwner(), itemId, parsed.data.quantity);
  if (!result.ok) return apiError('CONFLICT', result.message);

  return apiOk({ cart: serialiseCart(result.cart) });
}

/** Remove a line. Also how the app clears an `unavailable` row. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ itemId: string }> },
) {
  const { itemId } = await params;
  const result = await removeCartItem(await cartOwner(), itemId);
  if (!result.ok) return apiError('CONFLICT', result.message);

  return apiOk({ cart: serialiseCart(result.cart) });
}
