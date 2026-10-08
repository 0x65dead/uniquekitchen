/**
 * The media attached to a product, and their order — server only.
 *
 * `product_media` is a join table with a `position` column, and position 0 is
 * the primary media: it is what the listing card shows, what the order
 * confirmation email shows, and what gets snapshotted onto an order line. That
 * makes "which media is primary" an editorial decision, so it is a stored
 * ordering rather than whichever row the planner happens to return first.
 *
 * Two constraints shape everything here.
 *
 * `media_assets` is referenced `ON DELETE RESTRICT`, deliberately. Detaching an
 * image from a product does NOT delete the asset: an order placed last March
 * carries that CID in its line snapshot, and a receipt that renders a broken
 * image is a worse outcome than a few unreferenced rows. So removal unlinks,
 * and the bytes stay where the receipt expects them.
 *
 * Positions are rewritten as a dense 0..n-1 sequence on every change rather than
 * patched in place. Gaps and ties are what produce "the primary image changed by
 * itself" — two rows at position 0 order by whatever the index feels like — and
 * a table with at most a dozen rows per product does not need a cleverer scheme.
 */

import { query, withTransaction, type Tx } from '@/lib/db';

export type ProductMediaItem = {
  /** `product_media.id` — the link, which is what reorder and detach address. */
  id: string;
  mediaId: string;
  cid: string;
  mimeType: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  altText: string | null;
  position: number;
};

type MediaRow = {
  id: string;
  media_id: string;
  cid: string;
  filename: string;
  mime_type: string;
  size_bytes: string;
  alt_text: string | null;
  position: number;
};

function toItem(row: MediaRow): ProductMediaItem {
  return {
    id: row.id,
    mediaId: row.media_id,
    cid: row.cid,
    mimeType: row.mime_type,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    altText: row.alt_text,
    position: row.position,
  };
}

/** Everything attached to a product, primary first. */
export async function listProductMedia(productId: string): Promise<ProductMediaItem[]> {
  const rows = await query<MediaRow>(
    `SELECT pm.id, pm.media_id, m.cid, m.filename, m.mime_type,
            m.size_bytes::text AS size_bytes, pm.alt_text, pm.position
       FROM product_media pm
       JOIN media_assets m ON m.id = pm.media_id
      WHERE pm.product_id = $1
      ORDER BY pm.position, m.created_at`,
    [productId],
  );
  return rows.map(toItem);
}

/** Rewrites positions as 0..n-1 in the current order. Call inside a transaction. */
async function compactPositions(tx: Tx, productId: string): Promise<void> {
  await tx.query(
    `WITH ordered AS (
       SELECT pm.id, row_number() OVER (ORDER BY pm.position, pm.id) - 1 AS rank
         FROM product_media pm
        WHERE pm.product_id = $1
     )
     UPDATE product_media pm
        SET position = ordered.rank
       FROM ordered
      WHERE pm.id = ordered.id AND pm.position <> ordered.rank`,
    [productId],
  );
}

/**
 * Attaches already-uploaded assets to a product, appended after what is there.
 *
 * Takes media ids rather than files because the upload endpoint has already run
 * — it validated the bytes, pinned them and wrote `media_assets`. The check here
 * is a different one: that each id names a PUBLIC asset. Without it an admin
 * could attach a customer's private kitchen photograph to a shop listing by
 * pasting its id, since nothing else on this path asks what the asset was for.
 *
 * Returns how many rows were actually added; ids that are already attached, or
 * are not public, are skipped rather than failing the whole call.
 */
export async function attachProductMedia(
  tx: Tx,
  productId: string,
  mediaIds: readonly string[],
): Promise<number> {
  if (mediaIds.length === 0) return 0;

  const start = await tx.queryOne<{ next: string }>(
    `SELECT COALESCE(max(position) + 1, 0)::text AS next FROM product_media WHERE product_id = $1`,
    [productId],
  );

  const result = await tx.query<{ id: string }>(
    `INSERT INTO product_media (product_id, media_id, position)
     SELECT $1, m.id, $3::integer + (ordinality - 1)
       FROM unnest($2::uuid[]) WITH ORDINALITY AS given(media_id, ordinality)
       JOIN media_assets m ON m.id = given.media_id AND m.visibility = 'PUBLIC'
     ON CONFLICT (product_id, media_id) DO NOTHING
     RETURNING id`,
    [productId, [...mediaIds], Number(start.next)],
  );

  if (result.length > 0) await compactPositions(tx, productId);
  return result.length;
}

/** Unlinks one media asset. The asset itself is kept — see the module note. */
export async function detachProductMedia(productId: string, linkId: string): Promise<boolean> {
  return withTransaction(async (tx) => {
    const removed = await tx.query<{ id: string }>(
      `DELETE FROM product_media WHERE id = $1 AND product_id = $2 RETURNING id`,
      [linkId, productId],
    );
    if (removed.length === 0) return false;
    await compactPositions(tx, productId);
    return true;
  });
}

/** Makes one media asset the primary one, keeping the relative order of the rest. */
export async function setPrimaryProductMedia(productId: string, linkId: string): Promise<boolean> {
  return withTransaction(async (tx) => {
    const target = await tx.queryMaybe<{ id: string }>(
      `SELECT id FROM product_media WHERE id = $1 AND product_id = $2 FOR UPDATE`,
      [linkId, productId],
    );
    if (!target) return false;
    // -1 rather than 0: everything else keeps its number, and the compaction
    // below turns the sequence back into 0..n-1 with this row at the front.
    await tx.query(`UPDATE product_media SET position = -1 WHERE id = $1`, [linkId]);
    await compactPositions(tx, productId);
    return true;
  });
}

/**
 * Moves one media asset one step earlier or later.
 *
 * Buttons rather than drag-and-drop, because a list of a dozen thumbnails is
 * reorderable with two keystrokes this way and is not reorderable at all by
 * keyboard the other way.
 */
export async function moveProductMedia(
  productId: string,
  linkId: string,
  direction: 'up' | 'down',
): Promise<boolean> {
  return withTransaction(async (tx) => {
    const rows = await tx.query<{ id: string; position: number }>(
      `SELECT id, position FROM product_media WHERE product_id = $1 ORDER BY position, id FOR UPDATE`,
      [productId],
    );
    const index = rows.findIndex((row) => row.id === linkId);
    if (index === -1) return false;

    const swapWith = direction === 'up' ? index - 1 : index + 1;
    if (swapWith < 0 || swapWith >= rows.length) return false;

    const a = rows[index]!;
    const b = rows[swapWith]!;
    // Two UPDATEs through a temporary negative slot, because `position` carries
    // no unique constraint but a reader between the two statements would
    // otherwise see a tie and could render the wrong primary image.
    await tx.query(`UPDATE product_media SET position = -1 WHERE id = $1`, [a.id]);
    await tx.query(`UPDATE product_media SET position = $2 WHERE id = $1`, [b.id, a.position]);
    await tx.query(`UPDATE product_media SET position = $2 WHERE id = $1`, [a.id, b.position]);
    await compactPositions(tx, productId);
    return true;
  });
}

/** Alt text is the accessibility record for visual media; editable in place. */
export async function setProductMediaAltText(
  productId: string,
  linkId: string,
  altText: string | null,
): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `UPDATE product_media SET alt_text = $3 WHERE id = $1 AND product_id = $2 RETURNING id`,
    [linkId, productId, altText],
  );
  return rows.length > 0;
}
