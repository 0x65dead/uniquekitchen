import { searchSchema } from '@/lib/validation';
import { catalogueFacets, recordSearchQuery, searchProducts } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';
import { currentUser } from '@/server/session';
import { apiError, apiOk, firstIssueMessage, serialiseProductSummary } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const EMPTY_FACETS = {
  minPriceKobo: 0,
  maxPriceKobo: 0,
  categories: [] as { id: string; name: string; slug: string; count: number }[],
  tags: [] as { tag: string; count: number }[],
  ratedProducts: 0,
};

/**
 * The product grid, and the facets its filter sheet is built from.
 *
 * Validated by `searchSchema` — the same schema the web `/shop` page parses its
 * query string with — so a filter the website cannot express is not reachable
 * from the app either, and `sort`/`page`/`perPage` get the same bounds.
 *
 * Facets come back with the page because the filter sheet must show real
 * counts and a real price range. `ratedProducts` is why: the web UI hides a
 * "Top rated" sort when nothing has a review, and the app needs the same fact
 * to avoid offering a control that would rank nothing.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = searchSchema.safeParse({
    q: url.searchParams.get('q') ?? undefined,
    category: url.searchParams.get('category') ?? undefined,
    minPrice: url.searchParams.get('minPrice') ?? undefined,
    maxPrice: url.searchParams.get('maxPrice') ?? undefined,
    tags: url.searchParams.getAll('tags'),
    inStock: url.searchParams.get('inStock') ?? undefined,
    sort: url.searchParams.get('sort') ?? undefined,
    page: url.searchParams.get('page') ?? undefined,
    perPage: url.searchParams.get('perPage') ?? undefined,
  });

  if (!parsed.success) {
    return apiError(
      'BAD_REQUEST',
      firstIssueMessage(
        parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
        'That search could not be read.',
      ),
    );
  }

  const input = parsed.data;
  const [page, facets] = await Promise.all([
    readCatalogue(
      { items: [], total: 0, page: input.page, perPage: input.perPage, pageCount: 1 },
      () => searchProducts(input),
    ),
    readCatalogue(EMPTY_FACETS, () => catalogueFacets(input)),
  ]);

  // Recorded for the suggestion list, and only for a real term. The third
  // argument is a user id, not an address — `search_queries.user_id` is a uuid
  // column — so a guest search is logged with null rather than with anything
  // identifying. Failure here must not fail the search.
  if (input.q && input.q.length >= 2) {
    try {
      const user = await currentUser();
      await recordSearchQuery(input.q, page.total, user?.id ?? null);
    } catch {
      /* a search that cannot be logged is still a search */
    }
  }

  return apiOk(
    {
      items: page.items.map(serialiseProductSummary),
      total: page.total,
      page: page.page,
      perPage: page.perPage,
      pageCount: page.pageCount,
      facets,
    },
    'private, max-age=30, stale-while-revalidate=120',
  );
}
