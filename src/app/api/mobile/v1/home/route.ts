import { freeDeliveryThresholdKobo } from '@/server/cart';
import { listBestSellers, listCategories, listCurated, listNewestByDepartment } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';
import { apiOk, serialiseCategory, serialiseProductSummary } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Rails per department, so the home screen is not an endless scroll. */
const MAX_DEPARTMENT_RAILS = 4;
const PER_RAIL = 8;

/**
 * Everything the home screen renders, in one round trip.
 *
 * One request rather than five because the screen cannot be useful until it has
 * all of this, and five sequential round trips on a Nigerian mobile connection
 * is the difference between a skeleton that resolves and a skeleton that reads
 * as a hang.
 *
 * Note what is NOT here: no "trending", no "x people are viewing", no deal
 * clock. A rail is either an admin flag (`is_featured`, `is_new_arrival`), a
 * plain recency ordering within a department, or — for "Customer picks" — the
 * best-sellers ordering the website's own Customer picks uses, and its title
 * says which. The server knows `soldCount`; `serialiseProductSummary` does
 * not send it.
 *
 * A rail with nothing in it is omitted rather than sent empty, so the app never
 * has to decide whether to render a titled void.
 */
export async function GET() {
  const [categories, bestSellers, featured, newest, byDepartment, freeDelivery] = await Promise.all([
    readCatalogue([], listCategories),
    readCatalogue([], () => listBestSellers(PER_RAIL)),
    readCatalogue([], () => listCurated('featured', PER_RAIL)),
    readCatalogue([], () => listCurated('new-arrival', PER_RAIL)),
    readCatalogue(new Map<string, Awaited<ReturnType<typeof listCurated>>>(), () =>
      listNewestByDepartment(PER_RAIL),
    ),
    readCatalogue<number | null>(null, freeDeliveryThresholdKobo),
  ]);

  const departments = categories
    .filter((category) => category.parentId === null)
    .sort((a, b) => a.position - b.position);

  const rails: {
    key: string;
    title: string;
    subtitle: string | null;
    categorySlug: string | null;
    products: ReturnType<typeof serialiseProductSummary>[];
  }[] = [];

  // Customer picks first: the Home/Discovery flow puts it directly under
  // Collections, ahead of the admin-flagged and department rails.
  if (bestSellers.length > 0) {
    rails.push({
      key: 'customer-picks',
      title: 'Customer picks',
      subtitle: 'Most loved by buyers',
      categorySlug: null,
      products: bestSellers.map(serialiseProductSummary),
    });
  }

  if (featured.length > 0) {
    rails.push({
      key: 'featured',
      title: 'Picked for the home',
      subtitle: 'Chosen by our showroom team',
      categorySlug: null,
      products: featured.map(serialiseProductSummary),
    });
  }

  if (newest.length > 0) {
    rails.push({
      key: 'new-arrival',
      title: 'New in',
      subtitle: null,
      categorySlug: null,
      products: newest.map(serialiseProductSummary),
    });
  }

  // Departments that actually have stock, in catalogue order, capped. A
  // department with one product does not earn a rail — it earns a tile.
  let departmentRails = 0;
  for (const department of departments) {
    if (departmentRails >= MAX_DEPARTMENT_RAILS) break;
    const products = byDepartment.get(department.slug) ?? [];
    if (products.length < 2) continue;
    rails.push({
      key: `department:${department.slug}`,
      title: department.name,
      subtitle: null,
      categorySlug: department.slug,
      products: products.map(serialiseProductSummary),
    });
    departmentRails++;
  }

  return apiOk(
    {
      departments: departments.map(serialiseCategory),
      rails,
      freeDeliveryThresholdKobo: freeDelivery,
    },
    'private, max-age=60, stale-while-revalidate=300',
  );
}
