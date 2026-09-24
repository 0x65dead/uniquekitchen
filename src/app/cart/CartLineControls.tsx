'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { removeCartItemAction, updateCartItemAction } from '@/app/_actions/cart';
import { IDLE_ACTION_STATE, type ActionState } from '@/lib/action-state';

import styles from './CartLineControls.module.css';

interface CartLineControlsProps {
  itemId: string;
  productName: string;
  quantity: number;
  /** Null when the line is not inventory-tracked, so only the 99 cap applies. */
  maxQuantity: number | null;
  /** False once the catalogue can no longer supply the line at any quantity. */
  available: boolean;
}

/** Mirrors `updateCartItemSchema`, which rejects anything above 99. */
const MAX_PER_LINE = 99;

function StepButton({
  label,
  glyph,
  disabled,
}: {
  label: string;
  glyph: string;
  disabled: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      className={styles.step}
      type="submit"
      disabled={disabled || pending}
      aria-label={label}
    >
      <span aria-hidden="true">{glyph}</span>
    </button>
  );
}

function RemoveButton() {
  const { pending } = useFormStatus();
  return (
    <button className={styles.remove} type="submit" disabled={pending}>
      {pending ? 'Removing…' : 'Remove'}
    </button>
  );
}

/**
 * Remove one line, on its own.
 *
 * Used by the unavailable-items notice, where there is no quantity to step and
 * the only thing left to do with the line is clear it.
 */
export function RemoveItemButton({ itemId, label }: { itemId: string; label: string }) {
  const [state, action] = useActionState(removeCartItemAction, IDLE_ACTION_STATE);

  return (
    <form className={styles.inlineRemove} action={action}>
      <input type="hidden" name="itemId" value={itemId} />
      <button className={styles.remove} type="submit" aria-label={label}>
        Remove
      </button>
      {state.at && !state.ok ? (
        <span className={styles.error} role="status">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}

/**
 * Quantity and removal for one cart line.
 *
 * Each control is its own `<form>` carrying a hidden, already-computed
 * quantity, so the browser can post it natively before React has hydrated —
 * a cart that cannot be corrected until a bundle arrives is a cart people
 * abandon. The target quantity is in a hidden input rather than on the submit
 * button, so what gets posted does not depend on submitter semantics.
 *
 * The server re-checks stock on every one of these, so the disabled states
 * below are a courtesy, not the enforcement.
 */
export function CartLineControls({
  itemId,
  productName,
  quantity,
  maxQuantity,
  available,
}: CartLineControlsProps) {
  const [decreased, decreaseAction] = useActionState(updateCartItemAction, IDLE_ACTION_STATE);
  const [increased, increaseAction] = useActionState(updateCartItemAction, IDLE_ACTION_STATE);
  const [removed, removeAction] = useActionState(removeCartItemAction, IDLE_ACTION_STATE);

  // Three forms, one status line: whichever spoke last.
  const latest: ActionState = [decreased, increased, removed].reduce((newest, state) =>
    (state.at ?? 0) > (newest.at ?? 0) ? state : newest,
  );

  const ceiling = maxQuantity === null ? MAX_PER_LINE : Math.min(maxQuantity, MAX_PER_LINE);
  const atCeiling = quantity >= ceiling;
  // Stepping below one removes the line, so at one the control says so.
  const decreaseLabel =
    quantity <= 1 ? `Remove ${productName} from your cart` : `Decrease quantity of ${productName}`;

  return (
    <div className={styles.controls}>
      {available ? (
        <div className={styles.stepper}>
          <form action={decreaseAction}>
            <input type="hidden" name="itemId" value={itemId} />
            <input type="hidden" name="quantity" value={quantity - 1} />
            <StepButton label={decreaseLabel} glyph="−" disabled={false} />
          </form>

          {/* `output` rather than a disabled input: it is a computed result, and
              aria-live announces the new figure after a step without the page
              having to shout the whole line again. */}
          <output className={styles.count} aria-live="polite">
            {quantity}
          </output>

          <form action={increaseAction}>
            <input type="hidden" name="itemId" value={itemId} />
            <input type="hidden" name="quantity" value={quantity + 1} />
            <StepButton
              label={`Increase quantity of ${productName}`}
              glyph="+"
              disabled={atCeiling}
            />
          </form>
        </div>
      ) : null}

      <form action={removeAction}>
        <input type="hidden" name="itemId" value={itemId} />
        <RemoveButton />
      </form>

      {/* Only failures are worth interrupting for. A successful step is already
          visible in the count beside it. */}
      {latest.at && !latest.ok ? (
        <p className={styles.error} role="status">
          {latest.message}
        </p>
      ) : null}
    </div>
  );
}
