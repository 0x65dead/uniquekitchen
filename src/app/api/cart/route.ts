import { NextResponse } from 'next/server';

import { freeDeliveryThresholdKobo, getCart } from '@/server/cart';
import { cartOwner } from '@/server/session';
import { readCatalogue } from '@/server/health';

export const dynamic = 'force-dynamic';

export async function GET() {
  const owner = await cartOwner();
  const [cart, freeDeliveryThreshold] = await Promise.all([
    readCatalogue(null, () => getCart(owner)),
    readCatalogue<number | null>(null, freeDeliveryThresholdKobo),
  ]);

  return NextResponse.json(
    { cart, freeDeliveryThresholdKobo: freeDeliveryThreshold },
    {
      headers: {
        'Cache-Control': 'private, no-store',
      },
    },
  );
}
