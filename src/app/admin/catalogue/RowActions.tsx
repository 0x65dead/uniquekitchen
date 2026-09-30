'use client';

/**
 * Edit, disable and delete, on one catalogue row.
 *
 * The distinction this component exists to make visible is disable versus
 * delete. They look adjacent and they are not: disabling is reversible and
 * leaves every past order intact, while deleting is permanent and is only ever
 * available for a product that has never been ordered, carted, reviewed, wished
 * for or stocked. So deleting goes through a dialog that names the product and
 * its SKU, and for anything with history the dialog says why it cannot happen
 * and offers the reversible thing instead.
 *
 * `deletable` is a hint, not a permission. It comes from EXISTS checks at render
 * time and can be stale by the time the button is pressed — someone may have
 * bought the last one in the meantime. `deleteProduct` re-counts every reference
 * inside the transaction and refuses regardless of what this form posts, so a
 * stale `true` costs a readable error and never a bad delete.
 */

import Link from 'next/link';
import { useActionState, useRef } from 'react';

import { deleteProductAction, setProductStatusAction } from '@/app/_actions/admin-catalogue';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import styles from './page.module.css';

type Props = {
  productId: string;
  name: string;
  sku: string;
  status: string;
  deletable: boolean;
  /** Off on the edit page, where "Edit" would link to the page you are on. */
  showEditLink?: boolean;
};

/** What the one-click status button does next, given where the product is now. */
function nextStatus(status: string): { label: string; value: string; title: string } {
  if (status === 'PUBLISHED') {
    return {
      label: 'Disable',
      value: 'ARCHIVED',
      title: 'Removes it from the shop and blocks new purchases. Past orders are unaffected.',
    };
  }
  if (status === 'DRAFT') {
    return { label: 'Publish', value: 'PUBLISHED', title: 'Makes it findable and purchasable.' };
  }
  return {
    label: 'Restore',
    value: 'DRAFT',
    title: 'Brings it back as a draft so you can check it before publishing again.',
  };
}

export function RowActions({ productId, name, sku, status, deletable, showEditLink = true }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [statusState, statusAction, statusPending] = useActionState(
    setProductStatusAction,
    IDLE_ACTION_STATE,
  );
  const [deleteState, deleteAction, deletePending] = useActionState(
    deleteProductAction,
    IDLE_ACTION_STATE,
  );

  const next = nextStatus(status);

  return (
    <div className={styles.rowActions}>
      {showEditLink ? <Link href={`/admin/catalogue/${productId}`}>Edit</Link> : null}

      <form action={statusAction}>
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="status" value={next.value} />
        <button
          type="submit"
          disabled={statusPending}
          title={next.title}
          data-testid={`status-${next.value}`}
        >
          {statusPending ? '…' : next.label}
        </button>
      </form>

      <button
        type="button"
        className={styles.danger}
        onClick={() => dialog.current?.showModal()}
        data-testid="open-delete"
      >
        Delete
      </button>

      {statusState.at !== null && !statusState.ok ? (
        <span className={styles.error} role="alert">
          {statusState.message}
        </span>
      ) : null}

      <dialog ref={dialog} className={styles.dialog} aria-labelledby={`del-${productId}`}>
        {deletable ? (
          <>
            <h3 id={`del-${productId}`}>Permanently delete this product?</h3>
            <p>
              <strong>{name}</strong>
              <br />
              <span className={styles.sku}>{sku}</span>
            </p>
            <p>
              Nothing points at it, so the row can be removed outright. This cannot be undone, and{' '}
              <strong>{sku}</strong> will not be reissued to another product.
            </p>

            <form action={deleteAction}>
              <input type="hidden" name="productId" value={productId} />
              <div className={styles.dialogActions}>
                <button type="button" onClick={() => dialog.current?.close()}>
                  Keep it
                </button>
                <button
                  type="submit"
                  className={styles.danger}
                  disabled={deletePending}
                  data-testid="confirm-delete"
                >
                  {deletePending ? 'Deleting…' : 'Delete permanently'}
                </button>
              </div>
            </form>
          </>
        ) : (
          <>
            <h3 id={`del-${productId}`}>Permanent deletion unavailable</h3>
            <p>
              <strong>{name}</strong>
              <br />
              <span className={styles.sku}>{sku}</span>
            </p>
            <p>
              Other records point at this product — an order, a basket, a review, a wishlist or its
              stock history. Deleting the row would take their meaning with it: an old receipt would
              lose the item it was for.
            </p>
            <p>
              Disable it instead. It disappears from the shop and cannot be bought, while every
              order that already contains it stays exactly as it was.
            </p>

            <form action={statusAction}>
              <input type="hidden" name="productId" value={productId} />
              <input type="hidden" name="status" value="ARCHIVED" />
              <div className={styles.dialogActions}>
                <button type="button" onClick={() => dialog.current?.close()}>
                  Cancel
                </button>
                <button type="submit" disabled={statusPending} data-testid="disable-instead">
                  {statusPending ? 'Disabling…' : 'Disable instead'}
                </button>
              </div>
            </form>
          </>
        )}

        {deleteState.at !== null && !deleteState.ok ? (
          <p className={styles.error} role="alert">
            {deleteState.message}
          </p>
        ) : null}
      </dialog>
    </div>
  );
}
