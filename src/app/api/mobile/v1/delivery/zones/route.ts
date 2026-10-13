import { listDeliveryZones } from '@/server/pricing';
import { readCatalogue } from '@/server/health';
import { apiOk, serialiseDeliveryZone } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The delivery zones, so the app can show what a state will cost before the
 * customer has typed an address.
 *
 * An empty list is a real and current answer on this deployment — no zones are
 * configured — and the app must then say "delivery confirmed at checkout"
 * rather than imply free delivery. `configured` is returned explicitly so that
 * distinction cannot be lost in an `isEmpty()` check on the client.
 */
export async function GET() {
  const zones = await readCatalogue([], listDeliveryZones);

  return apiOk(
    {
      configured: zones.length > 0,
      zones: zones.map(serialiseDeliveryZone),
    },
    'private, max-age=300, stale-while-revalidate=900',
  );
}
