import { notFound } from 'next/navigation';
import { cache } from 'react';

import { findCategory } from '@/lib/taxonomy';
import { listCategories } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';

const NO_CATEGORIES: Awaited<ReturnType<typeof listCategories>> = [];

/**
 * Whether this department exists at all, in the database or in the taxonomy.
 *
 * Both are consulted for the reason the page does it: `lib/taxonomy.ts` is the
 * seed and the table is the truth, and a department can legitimately be in
 * either. The page's `resolveCategory` returns null exactly when both miss, so
 * this agrees with it by construction.
 */
const categoryExists = cache(async (slug: string): Promise<boolean> => {
  if (findCategory(slug)) return true;
  const all = await readCatalogue(NO_CATEGORIES, () => listCategories());
  return all.some((category) => category.slug === slug);
});

/**
 * Same mechanism as `p/[slug]/layout.tsx`, same reason: with `loading.tsx` on
 * this segment the status is committed before the page body runs, so the
 * refusal has to happen in a layout — which renders outside that boundary.
 * `/c/<unknown>` measured 404, then 200 once the skeleton was added, then 404
 * again with this file. Guarded by `tests/e2e/status-codes.spec.ts`.
 */
export default async function CategoryLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!(await categoryExists(slug))) notFound();
  return children;
}
