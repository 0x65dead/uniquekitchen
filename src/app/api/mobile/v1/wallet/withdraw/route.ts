import { z } from 'zod';

import { currentUser } from '@/server/session';
import { apiError, apiOk, firstIssueMessage, readJson } from '@/server/mobile-api';
import { requestWithdrawal } from '@/server/wallet';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const body = z.object({
  bankAccountId: z.string().uuid(),
  amountKobo: z.number().int().positive(),
});

/**
 * Refund to Bank. The wallet is debited when the transfer is initiated and
 * returned automatically if Paystack reports it failed or reversed — the
 * app's job is only to ask and then show the status the server reports.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to withdraw from your wallet.');

  const parsed = await readJson(request, body);
  if (!parsed.ok) {
    return apiError('BAD_REQUEST', firstIssueMessage(parsed.errors, 'Check the amount and bank account.'), parsed.errors);
  }

  const result = await requestWithdrawal(user, parsed.data);
  if (!result.ok) return apiError('UNAVAILABLE', result.message);
  return apiOk({ transfer: result.transfer });
}
