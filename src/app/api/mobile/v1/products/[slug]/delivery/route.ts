import { isNigerianState } from '@/lib/taxonomy';
import { getProductBySlug } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';
import { resolveDeliveryZone } from '@/server/pricing';
import {
  formatDeliveryWindow,
  minutesToDays,
  resolveProductDelivery,
} from '@/server/product-delivery';
import { apiError, apiOk } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * What delivery of this one product to this one state costs, and how long.
 *
 * The PDP shows a delivery line before there is a cart, so this resolves a
 * single-product basket down exactly the path checkout uses: the product's own
 * rule if it has one for that state, otherwise the delivery zone. The figures
 * are the server's; the app only formats them.
 *
 * `configured: false` is a real answer, and the app says so plainly. This
 * deployment has no delivery zones seeded, so a confident "₦0 delivery" would
 * be a fabrication — the honest line is "Delivery confirmed at checkout".
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const state = new URL(request.url).searchParams.get('state')?.trim() ?? '';
  if (!isNigerianState(state)) {
    return apiError('BAD_REQUEST', 'Choose a Nigerian state.');
  }

  const product = await readCatalogue(null, () => getProductBySlug(slug));
  if (product === null) return apiError('NOT_FOUND', 'That product could not be found.');

  const zone = await readCatalogue(null, () => resolveDeliveryZone(state, null));
  const resolved = await readCatalogue(null, () =>
    resolveProductDelivery(
      [product.id],
      state,
      zone ? { feeKobo: zone.feeKobo, minDays: zone.minDays, maxDays: zone.maxDays } : null,
    ),
  );

  if (resolved === null && zone === null) {
    return apiOk({
      state,
      configured: false,
      feeKobo: null,
      minDays: null,
      maxDays: null,
      window: null,
      zoneName: null,
    });
  }

  return apiOk({
    state,
    configured: true,
    feeKobo: resolved ? resolved.feeKobo : (zone?.feeKobo ?? 0),
    minDays: resolved ? minutesToDays(resolved.minMinutes) : (zone?.minDays ?? 0),
    maxDays: resolved ? minutesToDays(resolved.maxMinutes) : (zone?.maxDays ?? 0),
    window: resolved ? formatDeliveryWindow(resolved.minMinutes, resolved.maxMinutes) : null,
    zoneName: zone?.name ?? null,
  });
}
