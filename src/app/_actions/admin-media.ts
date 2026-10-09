'use server';

/**
 * Arranging the images on a product.
 *
 * File bytes upload directly from the browser to a short-lived Pinata URL.
 * The server signs the destination, size and MIME, then verifies the provider
 * object at `POST /api/media/complete` before it becomes catalogue media.
 * What is here is editorial management after registration: which image leads,
 * what order the rest are in, which ones come off, and what a screen reader is
 * told about each.
 *
 * Every export re-checks staff membership. The edit page is guarded, but an
 * action id is a URL and a guard on the page it was rendered from is not on the
 * code path when someone POSTs to it later.
 */

import { revalidatePath } from 'next/cache';

import { actionFailed, actionOk, type ActionState } from '@/lib/action-state';
import { uuidSchema } from '@/lib/validation';
import { recordAdminAudit } from '@/server/catalogue-admin';
import {
  detachProductMedia,
  moveProductMedia,
  setPrimaryProductMedia,
  setProductMediaAltText,
} from '@/server/product-media';
import { requireStaff, type SessionUser } from '@/server/session';

const DENIED = 'You do not have permission to manage catalogue media.';
const GONE = 'That image is no longer attached to this product.';

async function staffOrNull(): Promise<SessionUser | null> {
  try {
    return await requireStaff();
  } catch {
    return null;
  }
}

/** Both ids, or null if either is not a uuid this system would have issued. */
function readIds(formData: FormData): { productId: string; linkId: string } | null {
  const productId = uuidSchema.safeParse(formData.get('productId'));
  const linkId = uuidSchema.safeParse(formData.get('linkId'));
  if (!productId.success || !linkId.success) return null;
  return { productId: productId.data, linkId: linkId.data };
}

function refresh(productId: string): void {
  revalidatePath(`/admin/catalogue/${productId}`);
  revalidatePath('/admin/catalogue');
  revalidatePath('/shop');
}

/** Promotes one image to position 0 — the one every listing and receipt uses. */
export async function setPrimaryMediaAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const ids = readIds(formData);
  if (!ids) return actionFailed(GONE);

  const done = await setPrimaryProductMedia(ids.productId, ids.linkId);
  if (!done) return actionFailed(GONE);

  await recordAdminAudit(actor, 'product.media_reordered', ids.productId, {
    change: 'primary',
    link_id: ids.linkId,
  });
  refresh(ids.productId);
  return actionOk('Primary image updated.');
}

/** Moves one image one place earlier or later in the gallery. */
export async function moveMediaAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const ids = readIds(formData);
  if (!ids) return actionFailed(GONE);

  const raw = String(formData.get('direction') ?? '');
  if (raw !== 'up' && raw !== 'down') return actionFailed('That is not a direction.');

  const done = await moveProductMedia(ids.productId, ids.linkId, raw);
  if (!done) return actionFailed('That image is already at the end of the gallery.');

  await recordAdminAudit(actor, 'product.media_reordered', ids.productId, {
    change: raw,
    link_id: ids.linkId,
  });
  refresh(ids.productId);
  return actionOk('Order updated.');
}

/**
 * Takes an image off a product.
 *
 * Unlinks; does not delete. The asset stays in `media_assets` and stays pinned,
 * because an order placed months ago carries that CID in its line snapshot and
 * a receipt with a broken image is worse than an unreferenced row.
 */
export async function removeMediaAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const ids = readIds(formData);
  if (!ids) return actionFailed(GONE);

  const done = await detachProductMedia(ids.productId, ids.linkId);
  if (!done) return actionFailed(GONE);

  await recordAdminAudit(actor, 'product.media_removed', ids.productId, { link_id: ids.linkId });
  refresh(ids.productId);
  return actionOk('Image removed from this product.');
}

/** Sets the alt text a screen reader reads for one image. */
export async function setMediaAltTextAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await staffOrNull();
  if (!actor) return actionFailed(DENIED);

  const ids = readIds(formData);
  if (!ids) return actionFailed(GONE);

  const altText = String(formData.get('altText') ?? '').trim().slice(0, 240);
  const done = await setProductMediaAltText(ids.productId, ids.linkId, altText || null);
  if (!done) return actionFailed(GONE);

  refresh(ids.productId);
  return actionOk('Description saved.');
}
