import { notFound } from 'next/navigation';

import { loadProduct } from './product';

/**
 * Refuses a product that is not for sale, before the response is committed.
 *
 * ── The bug this exists for ───────────────────────────────────────────────
 *
 * `loading.tsx` on this segment wraps the page in a Suspense boundary, which is
 * the point of it: the shell and the skeleton go out immediately and the body
 * streams in behind. The cost is that the HTTP status is fixed by those first
 * bytes. A `notFound()` raised inside the page then renders the 404 *screen*
 * inside a **200 OK**, and an archived product is served to crawlers, caches
 * and link previews as a page that exists. Every browser assertion still
 * passed, because the words on the screen were right.
 *
 * Measured with `curl -o /dev/null -w '%{http_code}'`: `/p/<archived>` answered
 * 404 before `loading.tsx` existed, 200 after, and 404 again with this file.
 *
 * ── Why here and not in `generateMetadata` ────────────────────────────────
 *
 * Metadata is also awaited before the head is flushed, and it was tried — it
 * is not sufficient on its own. Removing this file while leaving the metadata
 * refusal in place put all three cases straight back to 200. A layout renders
 * outside the Suspense boundary its own segment's `loading.tsx` creates, and
 * that is what actually holds the status open.
 *
 * `tests/e2e/status-codes.spec.ts` asserts the codes directly, so a future
 * `loading.tsx` cannot quietly turn 404s back into 200s.
 *
 * No extra query: `loadProduct` is `cache()`d and the page and its metadata
 * call the same function.
 */
export default async function ProductLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if ((await loadProduct(slug)) === null) notFound();
  return children;
}
