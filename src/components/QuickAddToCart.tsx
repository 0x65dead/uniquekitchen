'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { addToCartAction } from '@/app/_actions/cart';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import { CartIcon } from './icons';
import { useToast } from './Toast';
import styles from './QuickAddToCart.module.css';

function SubmitButton({
  disabled,
  lastSuccessAt,
  pill = false,
}: {
  disabled: boolean;
  /** Epoch ms of the last confirmed add, stamped by the server action. */
  lastSuccessAt: number | null;
  /**
   * The labelled yellow pill used in a product card's buy row (the Shop
   * flow video's card), instead of the round icon button the rails use.
   * The accessible name is the same either way.
   */
  pill?: boolean;
}) {
  const { pending } = useFormStatus();
  // The tick shows for a beat after a confirmed add, then the button goes
  // back to being a cart. Expiry is a timer, not a render-time calculation,
  // so the flip back happens on its own without a parent re-render.
  const [expiredAt, setExpiredAt] = useState<number | null>(null);

  useEffect(() => {
    if (lastSuccessAt === null) return;
    const timer = window.setTimeout(() => setExpiredAt(lastSuccessAt), 1600);
    return () => window.clearTimeout(timer);
  }, [lastSuccessAt]);

  const added = lastSuccessAt !== null && expiredAt !== lastSuccessAt;

  return (
    <button
      className={`${styles.button}${pill ? ` ${styles.pill}` : ''}${added ? ` ${styles.added}` : ''}`}
      type="submit"
      aria-label={pending ? 'Adding to cart' : added ? 'Added to cart' : 'Add to cart'}
      title={pending ? 'Adding to cart' : added ? 'Added to cart' : 'Add to cart'}
      disabled={disabled || pending}
    >
      {added ? <span aria-hidden="true">✓</span> : <CartIcon size={17} />}
      {pill ? (
        <span aria-hidden="true">{pending ? 'Adding…' : added ? 'Added' : 'Add to cart'}</span>
      ) : null}
    </button>
  );
}

export function QuickAddToCart({
  productId,
  variantId,
  disabled = false,
  pill = false,
}: {
  productId: string;
  variantId?: string | null;
  disabled?: boolean;
  pill?: boolean;
}) {
  const [state, formAction] = useActionState(addToCartAction, IDLE_ACTION_STATE);
  const announced = useRef<number | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (state.at === null || state.at === announced.current) return;
    announced.current = state.at;
    if (state.ok) {
      window.dispatchEvent(new Event('uk:cart-updated'));
      toast({ message: state.message });
      return;
    }
    toast({ message: state.message, tone: 'error' });
  }, [state.at, state.ok, state.message, toast]);

  return (
    <form className={styles.form} action={formAction}>
      <input type="hidden" name="productId" value={productId} />
      {variantId ? <input type="hidden" name="variantId" value={variantId} /> : null}
      <input type="hidden" name="quantity" value="1" />
      {/* The celebration is honest: `lastSuccessAt` only exists once the
          server has confirmed the add — never on the tap itself, for the
          same reason the cart badge does not predict counts (CartBadge). */}
      <SubmitButton disabled={disabled} lastSuccessAt={state.ok ? state.at : null} pill={pill} />
    </form>
  );
}
