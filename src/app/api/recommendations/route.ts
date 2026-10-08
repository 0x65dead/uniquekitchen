import { NextResponse } from 'next/server';

import { listRecommendedProducts } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);
  const result = await readCatalogue(
    { items: [], total: 0, page, perPage: 20, pageCount: 1 },
    () => listRecommendedProducts(page, 20),
  );

  return NextResponse.json(result, {
    headers: { 'Cache-Control': 'private, max-age=30, stale-while-revalidate=120' },
  });
}
