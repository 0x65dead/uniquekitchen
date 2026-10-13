import { commerceConfig, paymentProviderConfig, publicConfig } from '@/lib/config';
import { CARD_IMAGE_WIDTHS, DEFAULT_IMAGE_QUALITY, IMAGE_WIDTHS } from '@/lib/media';
import { NIGERIAN_STATES } from '@/lib/taxonomy';
import { isDatabaseConfigured } from '@/server/health';
import { MOBILE_API_VERSION, apiOk } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * What the app needs to know before it can render anything.
 *
 * Three jobs:
 *
 *  - **Image delivery.** The app is sent the gateway base and the transform
 *    ladder rather than finished URLs, so it asks for the width a given card
 *    actually occupies. The quality and the ladder are the measured values
 *    from `src/lib/media.ts`; they are sent rather than hard-coded in Kotlin so
 *    re-measuring stays a one-file change on the server.
 *
 *  - **Capabilities.** The app hides a control whose server half does not
 *    exist rather than showing a button that fails. `stockNotifications` is
 *    false today — see BACKEND_GAP.md. A capability is never assumed true.
 *
 *  - **Commerce facts the app must not invent**: the states we deliver to, and
 *    whether payment is configured at all.
 */
export async function GET() {
  const commerce = commerceConfig();
  const payments = paymentProviderConfig();

  return apiOk(
    {
      apiVersion: MOBILE_API_VERSION,
      media: {
        /** Null when no gateway is configured: the app then draws placeholders. */
        baseUrl: publicConfig.mediaGateway ? `https://${publicConfig.mediaGateway}/ipfs` : null,
        widthParam: 'img-width',
        qualityParam: 'img-quality',
        quality: DEFAULT_IMAGE_QUALITY,
        widths: IMAGE_WIDTHS,
        cardWidths: CARD_IMAGE_WIDTHS,
      },
      commerce: {
        currency: 'NGN',
        states: NIGERIAN_STATES,
        maxQuantityPerLine: 99,
        unpaidOrderTtlHours: commerce.unpaidOrderTtlHours,
        bankTransferTtlHours: commerce.bankTransferTtlHours,
      },
      payments: {
        configured: payments.configured,
        provider: payments.configured ? payments.provider : null,
      },
      capabilities: {
        catalogue: isDatabaseConfigured(),
        /** No table, no endpoint. BACKEND_GAP.md records the contract. */
        stockNotifications: false,
        wishlist: true,
        reviews: true,
        kitchenDesign: true,
      },
    },
    'private, max-age=300',
  );
}
