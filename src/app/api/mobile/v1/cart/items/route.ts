import { addToCartSchema } from '@/lib/validation';
import { addToCart } from '@/server/cart';
import { hitRateLimit } from '@/server/rate-limit';
import { cartOwner, newGuestCartToken, ownerKey, setGuestCartCookie } from '@/server/session';
import { isProduction } from '@/lib/config';
import { apiError, apiOk, firstIssueMessage, readJson, serialiseCart } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Add to cart.
 *
 * The response is the whole cart, because the app's badge, its toast and its
 * cart screen all have to agree with the server and there is no second request
 * in which they could disagree. **The app does not increment anything
 * optimistically** — a refusal here is the common case, not the exception:
 * `addToCart` rejects an out-of-stock line, a quote-only product, and a
 * quantity beyond what stock allows, each with the wording the customer needs
 * to see ("Only 2 available"). A badge that went up and then came back down
 * would be the app inventing a fact.
 *
 * A guest needs a cart token before there is a cart to put anything in, so one
 * is minted and set here when the request arrives without it. That mirrors
 * what the web add-to-cart action does.
 */
export async function POST(request: Request) {
  const parsed = await readJson(request, addToCartSchema);
  if (!parsed.ok) {
    return apiError('BAD_REQUEST', firstIssueMessage(parsed.errors, 'That item could not be added.'));
  }

  let owner = await cartOwner();
  if (owner.kind === 'guest' && owner.cartToken === null) {
    const token = newGuestCartToken();
    await setGuestCartCookie(token, isProduction());
    owner = { kind: 'guest', cartToken: token };
  }

  // Bounded per cart owner: a stuck client retrying an add must not be able to
  // drive unlimited catalogue reads and writes.
  const limit = await hitRateLimit('mobile-cart-add', ownerKey(owner), {
    limit: 120,
    windowSeconds: 600,
  });
  if (!limit.allowed) {
    return apiError('RATE_LIMITED', 'That was a lot of taps. Wait a moment and try again.');
  }

  const result = await addToCart(owner, {
    productId: parsed.data.productId,
    variantId: parsed.data.variantId,
    quantity: parsed.data.quantity,
  });

  // CONFLICT, not BAD_REQUEST: the request was well formed and the catalogue
  // refused it. The app shows `message` verbatim and leaves the badge alone.
  if (!result.ok) return apiError('CONFLICT', result.message);

  return apiOk({ cart: serialiseCart(result.cart) });
}
