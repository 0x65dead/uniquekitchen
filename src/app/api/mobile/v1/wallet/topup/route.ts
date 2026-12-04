import { z } from 'zod';

import { currentUser } from '@/server/session';
import { apiError, apiOk, firstIssueMessage, readJson } from '@/server/mobile-api';
import { startWalletTopUp } from '@/server/wallet';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const body = z.object({ amountKobo: z.number().int().positive() });

/**
 * Open a Paystack checkout top-up. The app opens `authorizationUrl` in a
 * Custom Tab; the credit lands only when Paystack's webhook (confirmed by
 * our verify call) says the money arrived — returning to the app proves
 * nothing, and the wallet balance the app re-reads is the truth.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to top up your wallet.');

  const parsed = await readJson(request, body);
  if (!parsed.ok) {
    return apiError('BAD_REQUEST', firstIssueMessage(parsed.errors, 'Enter the amount to add.'), parsed.errors);
  }

  const result = await startWalletTopUp(user, parsed.data.amountKobo);
  if (!result.ok) return apiError('UNAVAILABLE', result.message);
  return apiOk({ authorizationUrl: result.authorizationUrl, reference: result.reference });
}
