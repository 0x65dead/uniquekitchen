'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { addToCartAction } from '@/app/_actions/cart';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import { CartIcon } from './icons';
import styles from './QuickAddToCart.module.css';

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      className={styles.button}
      type="submit"
      aria-label={pending ? 'Adding to cart' : 'Add to cart'}
      title={pending ? 'Adding to cart' : 'Add to cart'}
      disabled={disabled || pending}
    >
      <CartIcon size={17} />
    </button>
  );
}

export function QuickAddToCart({
  productId,
  variantId,
  disabled = false,
}: {
  productId: string;
  variantId?: string | null;
  disabled?: boolean;
}) {
  const [, formAction] = useActionState(addToCartAction, IDLE_ACTION_STATE);

  return (
    <form className={styles.form} action={formAction}>
      <input type="hidden" name="productId" value={productId} />
      {variantId ? <input type="hidden" name="variantId" value={variantId} /> : null}
      <input type="hidden" name="quantity" value="1" />
      <SubmitButton disabled={disabled} />
    </form>
  );
}
