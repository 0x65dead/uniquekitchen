import { checkoutQuoteSchema } from '@/lib/validation';
import { checkoutContext } from '@/server/checkout';
import { cartOwner, currentUser } from '@/server/session';
import { apiError, apiOk, firstIssueMessage, readJson, serialiseCart } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Re-price the cart for a chosen delivery state and promo code.
 *
 * A POST rather than a GET because it is how the checkout screen reacts to the
 * customer choosing a state, and because `resolvePromotion` records a usage
 * check against the signed-in customer. Nothing is written.
 *
 * `summary` is a *view* of `quoteOrder`'s calculation and never an input to it:
 * `POST /orders` re-derives every figure from the catalogue, the promotion
 * table and the delivery zone. So a client that tampered with what it shows
 * would only mislead itself — the charge comes from the server's own total.
 *
 * `blocked` is one of the four conditions `createOrder` refuses on
 * (`EMPTY`, `SOLD_OUT`, `QUOTE_ONLY`, `UNAVAILABLE`). The app disables "Place
 * order" and sends the customer back to the cart, which is where the offending
 * line is visible and removable — the same decision the web checkout makes.
 */
export async function POST(request: Request) {
  const parsed = await readJson(request, checkoutQuoteSchema);
  if (!parsed.ok) {
    return apiError(
      'BAD_REQUEST',
      firstIssueMessage(parsed.errors, 'Check your delivery state and promo code.'),
    );
  }

  const [owner, user] = await Promise.all([cartOwner(), currentUser()]);
  const context = await checkoutContext(owner, {
    state: parsed.data.state || null,
    deliveryZoneId: parsed.data.deliveryZoneId ?? null,
    promoCode: parsed.data.promoCode || null,
    userId: user?.id ?? null,
  });

  return apiOk({
    cart: serialiseCart(context.cart),
    summary: context.summary,
    blocked: context.blocked,
  });
}
