'use client';

/**
 * The media gallery for one product.
 *
 * Position 0 is the primary media item, and it is not a cosmetic choice: it is what
 * the listing card shows, what the order confirmation carries and what gets
 * snapshotted onto an order line. So it is a stored ordering with an explicit
 * "make primary" button rather than whichever row the planner returned first.
 *
 * Reordering is two buttons, not drag-and-drop. A dozen thumbnails are
 * reorderable with two keystrokes this way, and are not reorderable at all by
 * keyboard the other way.
 *
 * "Remove" unlinks the media asset from this product; it does not delete the file. An
 * order placed months ago carries that CID in its line snapshot, and a receipt
 * that renders a broken image is worse than an unreferenced row.
 */

import { useRouter } from 'next/navigation';
import { useActionState } from 'react';

import {
  moveMediaAction,
  removeMediaAction,
  setMediaAltTextAction,
  setPrimaryMediaAction,
} from '@/app/_actions/admin-media';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import { publicImageUrl, publicMediaUrl } from '@/lib/media';
import type { ProductMediaItem } from '@/server/product-media';
import { MediaUploadField } from './MediaUploadField';
import styles from './page.module.css';

function MediaCard({
  productId,
  item,
  index,
  total,
}: {
  productId: string;
  item: ProductMediaItem;
  index: number;
  total: number;
}) {
  const [primaryState, primaryAction, primaryPending] = useActionState(
    setPrimaryMediaAction,
    IDLE_ACTION_STATE,
  );
  const [moveState, moveAction, movePending] = useActionState(moveMediaAction, IDLE_ACTION_STATE);
  const [removeState, removeAction, removePending] = useActionState(
    removeMediaAction,
    IDLE_ACTION_STATE,
  );
  const [altState, altAction, altPending] = useActionState(
    setMediaAltTextAction,
    IDLE_ACTION_STATE,
  );

  const src = item.mimeType.startsWith('video/')
    ? publicMediaUrl(item.cid)
    : publicImageUrl(item.cid, { width: 320, fit: 'cover', format: 'auto' });
  const failure = [primaryState, moveState, removeState, altState].find(
    (state) => state.at !== null && !state.ok,
  );

  return (
    <li className={styles.mediaCard} data-primary={index === 0 ? 'true' : 'false'}>
      <div className={styles.mediaThumb}>
        {src === null ? (
          <span className={styles.muted}>No preview — media gateway not configured</span>
        ) : item.mimeType.startsWith('video/') ? (
          <video className={styles.mediaVideo} controls muted playsInline preload="none" loading="lazy">
            <source src={src} type={item.mimeType} />
          </video>
        ) : (
          // An admin thumbnail served straight from the gateway, which already
          // applied the width and format transform in the URL. Routing it
          // through next/image would re-fetch and re-encode a remote object
          // that is already the right size, on a page only staff ever open.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={item.altText ?? item.filename} width={160} height={160} loading="lazy" />
        )}
        {index === 0 ? <span className={styles.primaryBadge}>Primary</span> : null}
      </div>

      <p className={styles.mediaName} title={item.filename}>
        {item.filename}
      </p>

      <div className={styles.mediaButtons}>
        {index === 0 ? null : (
          <form action={primaryAction}>
            <input type="hidden" name="productId" value={productId} />
            <input type="hidden" name="linkId" value={item.id} />
            <button type="submit" disabled={primaryPending} data-testid="make-primary">
              {primaryPending ? '…' : 'Make primary'}
            </button>
          </form>
        )}

        <form action={moveAction}>
          <input type="hidden" name="productId" value={productId} />
          <input type="hidden" name="linkId" value={item.id} />
          <input type="hidden" name="direction" value="up" />
          <button type="submit" disabled={movePending || index === 0} aria-label="Move earlier">
            ←
          </button>
        </form>

        <form action={moveAction}>
          <input type="hidden" name="productId" value={productId} />
          <input type="hidden" name="linkId" value={item.id} />
          <input type="hidden" name="direction" value="down" />
          <button
            type="submit"
            disabled={movePending || index === total - 1}
            aria-label="Move later"
          >
            →
          </button>
        </form>

        <form action={removeAction}>
          <input type="hidden" name="productId" value={productId} />
          <input type="hidden" name="linkId" value={item.id} />
          <button
            type="submit"
            className={styles.danger}
            disabled={removePending}
            data-testid="remove-media"
          >
            {removePending ? '…' : 'Remove'}
          </button>
        </form>
      </div>

      <form action={altAction} className={styles.altForm}>
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="linkId" value={item.id} />
        <input
          name="altText"
          defaultValue={item.altText ?? ''}
          maxLength={240}
          placeholder="Describe this photo or video"
          aria-label={`Description for ${item.filename}`}
        />
        <button type="submit" disabled={altPending}>
          {altPending ? '…' : 'Save'}
        </button>
      </form>

      {failure ? (
        <p className={styles.error} role="alert">
          {failure.message}
        </p>
      ) : null}
    </li>
  );
}

export function ProductMediaManager({
  productId,
  items,
}: {
  productId: string;
  items: ProductMediaItem[];
}) {
  const router = useRouter();

  return (
    <>
      {items.length === 0 ? (
        <p className={styles.deliveryEmpty}>
          No media yet. Add product photos or a short video above.
        </p>
      ) : (
        <ul className={styles.mediaGrid}>
          {items.map((item, index) => (
            <MediaCard
              key={item.id}
              productId={productId}
              item={item}
              index={index}
              total={items.length}
            />
          ))}
        </ul>
      )}

      <MediaUploadField productId={productId} onUploaded={() => router.refresh()} />
    </>
  );
}
