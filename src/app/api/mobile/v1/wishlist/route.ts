import { z } from 'zod';

import { query } from '@/lib/db';
import { koboFromDb } from '@/lib/money';
import { uuidSchema } from '@/lib/validation';
import { readCatalogue } from '@/server/health';
import { currentUser } from '@/server/session';
import { apiError, apiOk, readJson } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type WishlistRow = {
  id: string;
  name: string;
  slug: string;
  price_kobo: string;
  status: string;
  image_cid: string | null;
};

const WISHLIST_SQL = `
  SELECT p.id, p.name, p.slug, p.price_kobo, p.status,
         (SELECT ma.cid FROM product_media pm
            JOIN media_assets ma ON ma.id = pm.media_id
           WHERE pm.product_id = p.id ORDER BY pm.position LIMIT 1) AS image_cid
    FROM wishlist_items w
    JOIN products p ON p.id = w.product_id
   WHERE w.user_id = $1
   ORDER BY w.created_at DESC`;

/**
 * The wishlist.
 *
 * `status` travels with each row because a saved product can be unpublished
 * after it was saved, and the app shows that plainly ("no longer available")
 * rather than linking to a page that 404s or, worse, offering to add it to a
 * cart that would refuse it.
 */
export async function GET() {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to see your saved items.');

  const rows = await readCatalogue<WishlistRow[]>([], () =>
    query<WishlistRow>(WISHLIST_SQL, [user.id]),
  );

  return apiOk({
    items: rows.map((row) => ({
      productId: row.id,
      name: row.name,
      slug: row.slug,
      priceKobo: koboFromDb(row.price_kobo),
      available: row.status === 'PUBLISHED',
      imageCid: row.image_cid,
    })),
  });
}

const productBody = z.object({ productId: uuidSchema });

/** Save a product. Idempotent — a second save is not an error. */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to save items.');

  const parsed = await readJson(request, productBody);
  if (!parsed.ok) return apiError('BAD_REQUEST', 'That product could not be saved.');

  await query(
    `INSERT INTO wishlist_items (user_id, product_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [user.id, parsed.data.productId],
  );
  return apiOk({ saved: true });
}

/** Remove a product, scoped to the caller's own rows. */
export async function DELETE(request: Request) {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to manage saved items.');

  const parsed = await readJson(request, productBody);
  if (!parsed.ok) return apiError('BAD_REQUEST', 'That product could not be removed.');

  await query(`DELETE FROM wishlist_items WHERE user_id = $1 AND product_id = $2`, [
    user.id,
    parsed.data.productId,
  ]);
  return apiOk({ saved: false });
}
