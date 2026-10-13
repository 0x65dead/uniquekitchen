import { EMPTY_CART, freeDeliveryThresholdKobo, getCart } from '@/server/cart';
import { readCatalogue } from '@/server/health';
import { cartOwner } from '@/server/session';
import { apiOk, serialiseCart } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The cart, priced now.
 *
 * Every figure on it is resolved from the catalogue at read time by
 * `priceLines()` — `cart_items` has no price column — so an admin price change
 * shows up in an open cart on the next read rather than honouring whatever the
 * app last cached. That is also why the app never stores a cart locally: there
 * is no version of it that stays true.
 *
 * Addressed only by owner (session user, or the guest token in the `uk_cart`
 * cookie the app's CookieJar holds). No cart id is accepted from the caller,
 * so one shopper cannot read another's cart.
 */
export async function GET() {
  const owner = await cartOwner();
  const [cart, freeDeliveryThreshold] = await Promise.all([
    readCatalogue(EMPTY_CART, () => getCart(owner)),
    readCatalogue<number | null>(null, freeDeliveryThresholdKobo),
  ]);

  return apiOk({
    cart: serialiseCart(cart),
    freeDeliveryThresholdKobo: freeDeliveryThreshold,
  });
}
