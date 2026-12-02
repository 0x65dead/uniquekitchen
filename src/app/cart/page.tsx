import type { Metadata } from 'next';
import Link from 'next/link';

import { EmptyState } from '@/components/EmptyState';
import { Price } from '@/components/Price';
import { ProductImage } from '@/components/ProductImage';
import { formatNaira } from '@/lib/money';
import { EMPTY_CART, freeDeliveryThresholdKobo, getCart, type CartLine } from '@/server/cart';
import { readCatalogue } from '@/server/health';
import { cartOwner } from '@/server/session';

import { CartLineControls, RemoveItemButton } from './CartLineControls';
import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'Your cart',
  // A cart is one shopper's private working state. Indexing it would be both
  // useless to searchers and a way for a stale snapshot to surface publicly.
  robots: { index: false, follow: false },
};

/** Prices, stock and the cart itself change under the customer. Never cached. */
export const dynamic = 'force-dynamic';

export default async function CartPage() {
  const owner = await cartOwner();
  const [cart, freeDeliveryThreshold] = await Promise.all([
    readCatalogue(EMPTY_CART, () => getCart(owner)),
    readCatalogue<number | null>(null, freeDeliveryThresholdKobo),
  ]);

  if (cart.lines.length === 0) {
    return (
      <div className={`uk-container ${styles.page}`}>
        <h1 className={styles.title}>Your cart</h1>
        {cart.unavailable.length ? <UnavailableNotice entries={cart.unavailable} /> : null}
        <EmptyState
          title="Your cart is empty"
          description="Browse kitchens, bedroom, décor, fashion and electronics — every price in naira, delivered across Nigeria."
          actionHref="/shop"
          actionLabel="Start shopping"
        />
      </div>
    );
  }

  // Three reasons checkout cannot proceed, each needing its own wording: stock
  // that ran out while the cart sat, an item that has since become
  // made-to-order, and a product the showroom has stopped selling outright. All
  // three are resolved by the customer, so all three say how.
  //
  // `soldOut` and `quoteOnly` come from `cart.lines`: still priceable, still
  // shown, but not fulfillable at the quantity asked for. `cart.unavailable` is
  // the harder case — no price at all, so not in `cart.lines` — and it blocks
  // too. It did not use to: order creation skipped those lines and charged for
  // the rest, which is the defect `createOrder`'s `PRODUCT_UNAVAILABLE` refusal
  // and this condition close together. The button and the server now agree, so
  // the customer is never sent to a checkout that will refuse them.
  const soldOut = cart.lines.filter((line) => !line.available);
  const quoteOnly = cart.lines.filter((line) => line.requiresQuote);
  const canCheckout =
    soldOut.length === 0 && quoteOnly.length === 0 && cart.unavailable.length === 0;

  return (
    <div className={`uk-container ${styles.page}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>Your cart</h1>
        <p className={styles.count}>
          {cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'}
        </p>
      </header>

      {cart.unavailable.length ? <UnavailableNotice entries={cart.unavailable} /> : null}

      <div className={styles.layout}>
        <section aria-label="Items in your cart">
          <ul className={styles.lines}>
            {cart.lines.map((line) => (
              <li key={line.itemId}>
                <CartLineRow line={line} />
              </li>
            ))}
          </ul>
        </section>

        <aside className={styles.summary} aria-label="Order summary">
          <div className={styles.summaryCard}>
            <h2 className={styles.summaryTitle}>Summary</h2>

            {freeDeliveryThreshold !== null && freeDeliveryThreshold > 0 ? (
              <FreeDeliveryProgress
                subtotalKobo={cart.subtotalKobo}
                thresholdKobo={freeDeliveryThreshold}
              />
            ) : null}

            <dl className={styles.totals}>
              <div className={styles.totalRow}>
                <dt>Subtotal</dt>
                <dd className="uk-numeric">{formatNaira(cart.subtotalKobo)}</dd>
              </div>
              <div className={styles.totalRow} data-tone="muted">
                <dt>Delivery</dt>
                <dd>Not charged online</dd>
              </div>
            </dl>

            {/* No "total" here. Delivery is not priced online at all — the
                delivery partner confirms the fee after the order is placed,
                before dispatch (see quoteOrder) — and a total that quietly
                omits that fact is a number the customer would be right to
                feel misled by. So the cart says it plainly, up front. */}
            <p className={styles.note}>
              Delivery is not charged online — your delivery partner confirms the fee
              before dispatch. Nothing is charged until you confirm.
            </p>

            {canCheckout ? (
              <Link className="uk-button uk-button--block uk-button--lg" href="/checkout">
                Checkout
              </Link>
            ) : (
              <>
                <button className="uk-button uk-button--block uk-button--lg" type="button" disabled>
                  Checkout
                </button>
                <p className={styles.blocked} role="status">
                  {cart.unavailable.length
                    ? `Remove the ${cart.unavailable.length === 1 ? 'item that is' : 'items that are'} no longer available to continue.`
                    : soldOut.length
                      ? `Remove the ${soldOut.length === 1 ? 'item that is' : 'items that are'} out of stock to continue.`
                      : 'Made-to-order items are quoted separately. Remove them here and request a design, and we will come back with a price.'}
                </p>
              </>
            )}

            <Link className={styles.continue} href="/shop">
              Continue shopping
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}

/**
 * Lines the catalogue can no longer price — unpublished or deleted since they
 * were added.
 *
 * The wording matters. These rows are still in the cart; they are excluded
 * from the count, the subtotal and the order, but nothing has been deleted,
 * because a product unpublished for ten minutes must not wipe every open cart.
 * Saying "removed" would therefore be false, and it would be false again on
 * every page load. So the notice says what is true — this cannot be bought
 * right now — and offers the one action that resolves it.
 */
function UnavailableNotice({
  entries,
}: {
  entries: { itemId: string; productName: string; reason: string }[];
}) {
  return (
    <div className={styles.removed} role="status">
      <p className={styles.removedTitle}>
        {entries.length === 1
          ? 'One item is unavailable'
          : `${entries.length} items are unavailable`}
      </p>
      <p className={styles.removedLede}>
        {entries.length === 1 ? 'It is' : 'They are'} not included in your subtotal and{' '}
        {entries.length === 1 ? 'will' : 'they will'} not be ordered.
      </p>
      <ul className={styles.removedList}>
        {entries.map((entry) => (
          <li key={entry.itemId} className={styles.removedItem}>
            <span>
              {entry.productName} — {entry.reason.toLowerCase()}
            </span>
            <RemoveItemButton
              itemId={entry.itemId}
              label={`Remove ${entry.productName} from your cart`}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function FreeDeliveryProgress({
  subtotalKobo,
  thresholdKobo,
}: {
  subtotalKobo: number;
  thresholdKobo: number;
}) {
  const remaining = Math.max(0, thresholdKobo - subtotalKobo);
  const progress = Math.min(1, subtotalKobo / thresholdKobo);

  return (
    <div className={styles.deliveryProgress}>
      <div className={styles.deliveryProgressHead}>
        <strong>
          {remaining > 0
            ? `Add ${formatNaira(remaining)} more for free delivery`
            : 'Free delivery threshold reached'}
        </strong>
        <span>{Math.round(progress * 100)}%</span>
      </div>
      <div className={styles.deliveryTrack} aria-hidden="true">
        <span style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      <p>Available on eligible delivery zones. Final eligibility is confirmed at checkout.</p>
    </div>
  );
}

function CartLineRow({ line }: { line: CartLine }) {
  return (
    <article className={styles.line} data-available={line.available ? 'yes' : 'no'}>
      <Link className={styles.thumb} href={`/p/${line.productSlug}`} tabIndex={-1} aria-hidden="true">
        <ProductImage
          cid={line.imageCid}
          alt=""
          seed={line.productName}
          sizes="(min-width: 40rem) 7rem, 5.5rem"
        />
      </Link>

      <div className={styles.body}>
        <h3 className={styles.name}>
          <Link href={`/p/${line.productSlug}`}>{line.productName}</Link>
        </h3>

        <p className={styles.meta}>
          {line.variantName ? <span className={styles.variant}>{line.variantName}</span> : null}
          <span className="uk-reference">{line.sku}</span>
        </p>

        <Price kobo={line.unitPriceKobo} compareAtKobo={line.compareAtKobo} size="sm" />

        {line.notice ? (
          <p className={styles.notice} data-tone={line.available ? 'warn' : 'gone'}>
            {line.notice}
          </p>
        ) : null}

        {line.requiresQuote ? (
          <p className={styles.notice} data-tone="warn">
            Made to order — priced after measuring
          </p>
        ) : null}

        <div className={styles.footer}>
          <CartLineControls
            itemId={line.itemId}
            productName={line.productName}
            quantity={line.quantity}
            maxQuantity={line.maxQuantity}
            available={line.available}
          />

          {line.available ? (
            <p className={`${styles.lineTotal} uk-numeric`}>
              <span className="uk-visually-hidden">Line total </span>
              {formatNaira(line.lineTotalKobo)}
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
