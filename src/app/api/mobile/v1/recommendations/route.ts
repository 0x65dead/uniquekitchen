import { listRecommendedProducts } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';
import { apiOk, serialiseProductSummary } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const PER_PAGE = 20;

/**
 * The paged "you may also like" grid under the home rails.
 *
 * Ordered by the admin's own flags and by real paid-order quantities — the SQL
 * is in `listRecommendedProducts`. It is not personalised, and the app's
 * heading does not claim that it is.
 */
export async function GET(request: Request) {
  const raw = Number(new URL(request.url).searchParams.get('page') ?? '1');
  const page = Number.isFinite(raw) ? Math.min(500, Math.max(1, Math.trunc(raw))) : 1;

  const result = await readCatalogue(
    { items: [], total: 0, page, perPage: PER_PAGE, pageCount: 1 },
    () => listRecommendedProducts(page, PER_PAGE),
  );

  return apiOk(
    {
      items: result.items.map(serialiseProductSummary),
      total: result.total,
      page: result.page,
      perPage: result.perPage,
      pageCount: result.pageCount,
    },
    'private, max-age=30, stale-while-revalidate=120',
  );
}
