'use client';

/**
 * "Update stock", kept where it has always been — on the row.
 *
 * The number in the box is `quantity`: units on the shelf, reserved ones
 * included. That is worth stating because the column beside it used to show
 * `quantity - reserved` while this box showed `quantity`, so an admin reading
 * "3 available" and typing 3 was unwittingly writing off two units held for an
 * open order. The table now shows stock, reserved and available as three
 * separate columns, and this box is labelled for the one it actually sets.
 *
 * The browser never touches inventory directly. This posts to a server action
 * which validates the figure, compares it against what is already reserved and
 * writes the change through the existing inventory path, so every movement has
 * an author and a reason.
 */

import { useActionState } from 'react';

import { updateInventoryAction } from '@/app/_actions/admin-catalogue';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import styles from './page.module.css';

export function InventoryForm({
  productId,
  quantity,
  compact = true,
}: {
  productId: string;
  quantity: number;
  compact?: boolean;
}) {
  const [state, action, pending] = useActionState(updateInventoryAction, IDLE_ACTION_STATE);

  return (
    <form action={action} className={styles.stockForm}>
      <input type="hidden" name="productId" value={productId} />
      <input
        name="quantity"
        type="number"
        min="0"
        step="1"
        defaultValue={quantity}
        aria-label="Units on the shelf"
        data-testid="stock-input"
        required
      />
      <button type="submit" disabled={pending} data-testid="stock-save">
        {pending ? '…' : compact ? 'Save' : 'Update stock'}
      </button>

      {state.at !== null ? (
        <span
          role={state.ok ? 'status' : 'alert'}
          className={state.ok ? styles.success : styles.error}
        >
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
