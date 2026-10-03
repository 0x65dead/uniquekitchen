'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { addToCartAction } from '@/app/_actions/cart';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import { formatNaira } from '@/lib/money';
import type { ProductVariant } from '@/server/catalogue';

import { useCartCount } from './CartProvider';
import { useToast } from './Toast';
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
  const { bump } = useCartCount();
  const toast = useToast();

  /**
   * Predict the cart count, then correct it if the server disagrees.
   *
   * The quantity is read out of the `FormData` the action is about to receive
   * rather than from a piece of React state, so the prediction is made from the
   * same bytes the server will act on. A number typed into the box a moment
   * before hydration finished is therefore counted correctly — and that is not
   * hypothetical, it is the case `bad-day.spec.ts` exists to protect.
   */
  const pending = useRef(0);
  /**
   * `onSubmit`, not a wrapper around `formAction`.
   *
   * The obvious shape — `action={(formData) => { bump(); formAction(formData) }}`
   * — posts the action **twice**. React treats the wrapper as the form's action
   * and dispatches it, and the `formAction` called inside dispatches again; one
   * of the two is then aborted. Usually the real one wins and nothing looks
   * wrong. Roughly one time in five the abort wins, `useActionState` never
   * receives a result, and the button sits on "Adding…" for ever while the item
   * *is* in the cart — a hang in the only control on the page that matters.
   * Reproduced 5x and fixed here; three end-to-end tests were failing on it.
   *
   * `onSubmit` runs before the action and does not replace it, so there is
   * exactly one dispatch. The quantity still comes out of the form's own
   * `FormData` rather than React state, which is the point — it is the same
   * bytes the server will act on, so a number typed in before hydration
   * finished is counted correctly.
   */
  const predict = (form: HTMLFormElement) => {
    const quantity = Number(new FormData(form).get('quantity'));
    pending.current = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
    bump(pending.current);
  };

  /**
   * Announce the result once, and take the prediction back if it was wrong.
   *
   * Keyed on `state.at` — an epoch millisecond stamped by the action — because
   * adding the same item twice produces two identical messages, and comparing
   * the text would swallow the second confirmation.
   */
  const announced = useRef<number | null>(null);
  useEffect(() => {
    if (state.at === null || state.at === announced.current) return;
    announced.current = state.at;

    if (state.ok) {
      toast({ message: state.message });
      return;
    }
    // The server refused. The badge is now one too high, and a cart count that
    // overstates what is in the basket is the kind of small lie that is found
    // at checkout, which is the worst possible moment.
    bump(-pending.current);
    toast({ message: state.message, tone: 'error' });
  }, [state.at, state.ok, state.message, bump, toast]);

  /**
   * Keep the variant select's *attribute* default in step with the chosen value.
   *
   * React 19 resets a form once its action completes, and the reset restores
   * every control to its attribute default rather than to whatever React last
   * rendered. For an `<input>` that is harmless — React rewrites the value
   * attribute from `defaultValue` on every render, so the reset puts back the
   * same text. It does not do that for `<select>`: the matching option is marked
   * `defaultSelected` at mount and never again.
   *
   * So adding to the cart succeeded, and the reset then snapped the select back
   * to "Choose an option". Because the control is `required`, the *next* tap was
   * refused by the browser's own validation, which renders no message into the
   * page — while this form's `role="status"` still read "Added to your cart" from
   * the previous add. A customer buying two of something tapped twice, was told
   * twice that it had been added, and got one. Measured: the header count stayed
   * at 1.
   *
   * A plain controlled `value={variantId}` does **not** fix this, which is worth
   * knowing before simplifying it back. The reset is a `form.reset()` against the
   * DOM; React's state is unchanged by it, so nothing re-renders and the
   * controlled value is never re-applied. The attribute has to be corrected
   * instead, which is what `CheckoutForm` does for the delivery-state select and
   * what `PayForm` avoids entirely by using radios.
   *
   * Quantity is deliberately left alone: resetting "how many" to 1 after a
   * successful add is conventional and wanted. It is "what" that must survive.
   */
  const [variantId, setVariantId] = useState('');
  const variantRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const select = variantRef.current;
    if (!select) return;

    /*
     * A value already in the DOM that React knows nothing about was chosen by the
     * customer before hydration finished. On a 4x-slower phone that is ordinary,
     * and it is the whole point of this form working without JavaScript — so it
     * is adopted, not overwritten. Writing `''` over it here cost a real add in
     * the throttled E2E run: the choice vanished, `required` then blocked the
     * submit, and the button went dead.
     */
    if (!variantId && select.value) {
      setVariantId(select.value);
      return;
    }

    for (const option of select.options) option.defaultSelected = option.value === variantId;
    // Repairs a reset that has already happened, which is the post-action case.
    if (select.value !== variantId) select.value = variantId;
  }, [variantId, state.at]);

  const sellable = variants.filter((variant) => variant.inStock);
  const hasVariants = variants.length > 0;
  // Every variant sold out is a different situation from "pick one": there is
  // nothing to pick, so the control is disabled rather than empty.
  const canBuy = inStock && (!hasVariants || sellable.length > 0);
  const max = availableQuantity && availableQuantity > 0 ? Math.min(availableQuantity, 99) : 99;

  return (
    <form
      className={styles.form}
      action={formAction}
      onSubmit={(event) => predict(event.currentTarget)}
    >
      <input type="hidden" name="productId" value={productId} />

      {hasVariants ? (
        <label className={styles.field}>
          <span className={styles.label}>Option</span>
          <select
            className={styles.select}
            name="variantId"
            ref={variantRef}
            required
            defaultValue=""
            onChange={(event) => setVariantId(event.target.value)}
          >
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
