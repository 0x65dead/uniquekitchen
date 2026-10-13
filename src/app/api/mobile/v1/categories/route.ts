import { listCategories } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';
import { apiOk, serialiseCategory } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Every published category, flat, with `parentId` so the app builds the tree.
 *
 * Flat rather than nested because the app renders the same rows three ways —
 * department tiles, the filter sheet's list, and the chip row — and each wants
 * a different shape. One list plus a parent pointer is cheaper than three.
 */
export async function GET() {
  const categories = await readCatalogue([], listCategories);
  return apiOk(
    { categories: categories.map(serialiseCategory) },
    'private, max-age=120, stale-while-revalidate=600',
  );
}
