import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { ProductImage } from '@/components/ProductImage';
import { idleCheckoutState, type CheckoutState } from '@/lib/checkout-state';
import { formatNaira } from '@/lib/money';
import { defaultAddress } from '@/server/addresses';
import type { CartLine } from '@/server/cart';
import { checkoutContext } from '@/server/checkout';
import { isDatabaseConfigured } from '@/server/health';
import { cartOwner, currentUser } from '@/server/session';

import { CheckoutForm } from './CheckoutForm';
import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'Checkout',
  // Nothing here is public, and a crawler following a stale link into someone
  // else's checkout would be indexing a session, not a page.
  robots: { index: false, follow: false },
};

/** Stock, prices and promotions all move under the customer. Never cached. */
export const dynamic = 'force-dynamic';

export default async function CheckoutPage() {
  // Without a database there is no cart to check out. The cart page already
  // says so honestly and carries the setup notice, so send them there rather
  // than writing a second copy of the same explanation.
  if (!isDatabaseConfigured()) redirect('/cart');

  const [owner, user] = await Promise.all([cartOwner(), currentUser()]);
  const saved = user ? await defaultAddress(user.id) : null;

  // Priced against the saved address on first paint, so a returning customer
  // sees a real delivery fee and a real total before touching anything.
  const context = await checkoutContext(owner, {
    state: saved?.state ?? null,
    userId: user?.id ?? null,
  });

  // The three reasons checkout cannot proceed are the three the cart page
  // already explains, each with the action that fixes it. Duplicating that
  // wording here would mean maintaining it twice and drifting once.
  if (context.blocked) redirect('/cart');

  const initialState: CheckoutState = {
    ...idleCheckoutState(context.summary),
    values: prefill(user, saved),
  };

  return (
    <div className={`uk-container ${styles.page}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>Checkout</h1>
        <Link className={styles.back} href="/cart">
          Back to cart
        </Link>
      </header>

      {context.cart.unavailable.length ? (
        <p className={styles.unavailable} role="status">
          {context.cart.unavailable.length === 1
            ? 'One item in your cart is unavailable and will not be ordered.'
            : `${context.cart.unavailable.length} items in your cart are unavailable and will not be ordered.`}{' '}
          <Link href="/cart">Review your cart</Link>
        </p>
      ) : null}

      <CheckoutForm
        initialState={initialState}
        canSaveAddress={user !== null}
        // Minted per page load and carried in a hidden field, so a
        // double-clicked button or a refreshed POST lands on the same key and
        // `createOrder` returns the order it already made instead of a second
        // one. A fresh visit is a fresh key, because that is a fresh order.
        idempotencyKey={`ck_${crypto.randomUUID()}`}
        items={<SummaryItems lines={context.cart.lines} />}
      />
    </div>
  );
}

/**
 * What the form starts with.
 *
 * The contact block is the account holder — the person who gets the receipt
 * and the status emails. The delivery block is whoever is at the door, which
 * is often the same person and sometimes deliberately is not, so it is seeded
 * from the saved address first and falls back to the account only for the two
 * fields an empty address book cannot supply.
 */
function prefill(
  user: { fullName: string; email: string; phone: string | null } | null,
  saved: {
    fullName: string;
    phone: string;
    street: string;
    area?: string | undefined;
    city: string;
    state: string;
    postalCode?: string | undefined;
  } | null,
): Record<string, string> {
  return {
    contactName: user?.fullName ?? '',
    contactEmail: user?.email ?? '',
    contactPhone: user?.phone ?? '',
    'deliveryAddress.fullName': saved?.fullName ?? user?.fullName ?? '',
    'deliveryAddress.phone': saved?.phone ?? user?.phone ?? '',
    'deliveryAddress.street': saved?.street ?? '',
    'deliveryAddress.area': saved?.area ?? '',
    'deliveryAddress.city': saved?.city ?? '',
    'deliveryAddress.state': saved?.state ?? '',
    'deliveryAddress.postalCode': saved?.postalCode ?? '',
  };
}

/**
 * The order, restated.
 *
 * Deliberately not the cart page's line component: there are no quantity
 * steppers and no remove buttons here. Changing the order is one click away
 * in the header, and controls that mutate the thing being confirmed, on the
 * screen where it is confirmed, are how a customer buys the wrong quantity.
 */
function SummaryItems({ lines }: { lines: CartLine[] }) {
  return (
    <ul className={styles.items}>
      {lines.map((line) => (
        <li className={styles.item} key={line.itemId}>
          <div className={styles.thumb}>
            <ProductImage cid={line.imageCid} alt="" seed={line.productName} sizes="3.25rem" />
            <span className={styles.qty} aria-hidden="true">
              {line.quantity}
            </span>
          </div>

          <div className={styles.itemBody}>
            <p className={styles.itemName}>{line.productName}</p>
            {line.variantName ? <p className={styles.itemMeta}>{line.variantName}</p> : null}
            <p className={styles.itemMeta}>
              <span className="uk-visually-hidden">Quantity </span>
              {line.quantity} × {formatNaira(line.unitPriceKobo)}
            </p>
          </div>

          <p className={`${styles.itemTotal} uk-numeric`}>
            <span className="uk-visually-hidden">Line total </span>
            {formatNaira(line.lineTotalKobo)}
          </p>
        </li>
      ))}
    </ul>
  );
}
