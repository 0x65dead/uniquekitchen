'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { addToCartAction } from '@/app/_actions/cart';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import { formatNaira } from '@/lib/money';
import type { ProductVariant } from '@/server/catalogue';

import styles from './AddToCartForm.module.css';

interface AddToCartFormProps {
  productId: string;
  variants: ProductVariant[];
  inStock: boolean;
  /** Null when the product is not inventory-tracked, so any quantity is fine. */
  availableQuantity: number | null;
}

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className={`uk-button ${styles.submit}`} type="submit" disabled={disabled || pending}>
      {pending ? 'Adding…' : 'Add to cart'}
    </button>
  );
}

/**
 * Add to cart.
 *
 * A real `<form>` posting to a server action, so the item is added whether or
 * not the JavaScript bundle has arrived — on a slow connection that is the
 * difference between a sale and a dead button. With JavaScript, `useActionState`
 * renders the outcome inline; without it, the browser posts natively, the page
 * re-renders and the header cart count is the confirmation.
 *
 * Nothing about money is in this form. It posts a product id, an optional
 * variant id and a quantity; the price is resolved server-side from the
 * catalogue every time the cart is read.
 */
export function AddToCartForm({
  productId,
  variants,
  inStock,
  availableQuantity,
}: AddToCartFormProps) {
  const [state, formAction] = useActionState(addToCartAction, IDLE_ACTION_STATE);

  const sellable = variants.filter((variant) => variant.inStock);
  const hasVariants = variants.length > 0;
  // Every variant sold out is a different situation from "pick one": there is
  // nothing to pick, so the control is disabled rather than empty.
  const canBuy = inStock && (!hasVariants || sellable.length > 0);
  const max = availableQuantity && availableQuantity > 0 ? Math.min(availableQuantity, 99) : 99;

  return (
    <form className={styles.form} action={formAction}>
      <input type="hidden" name="productId" value={productId} />

      {hasVariants ? (
        <label className={styles.field}>
          <span className={styles.label}>Option</span>
          <select className={styles.select} name="variantId" required defaultValue="">
            <option value="" disabled>
              Choose an option
            </option>
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id} disabled={!variant.inStock}>
                {variant.name} — {formatNaira(variant.priceKobo)}
                {variant.inStock ? '' : ' (sold out)'}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div className={styles.row}>
        <label className={styles.qtyField}>
          <span className={styles.label}>Qty</span>
          <input
            className={styles.qty}
            type="number"
            name="quantity"
            defaultValue={1}
            min={1}
            max={max}
            step={1}
            inputMode="numeric"
            required
          />
        </label>

        <SubmitButton disabled={!canBuy} />
      </div>

      {/* Polite, not assertive: adding to a cart is a confirmation, not an
          interruption worth cutting off whatever is being read. */}
      <p
        className={styles.status}
        data-tone={state.ok ? 'ok' : 'error'}
        role="status"
        aria-live="polite"
      >
        {state.at ? state.message : ''}
      </p>

      {!canBuy ? (
        <p className={styles.soldOut}>
          Out of stock. Ask us to source it and we will come back with a lead time.
        </p>
      ) : null}
    </form>
  );
}
