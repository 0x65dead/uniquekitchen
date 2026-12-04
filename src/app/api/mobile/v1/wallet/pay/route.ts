import { z } from 'zod';

import { currentUser } from '@/server/session';
import { apiError, apiOk, firstIssueMessage, readJson } from '@/server/mobile-api';
import { orderNumberSchema } from '@/lib/validation';
import { payOrderFromWallet } from '@/server/wallet';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const body = z.object({ orderNumber: orderNumberSchema });

/**
 * Pay for one of the customer's orders from the wallet balance. Atomic on
 * the server: the debit and the order's PAID transition commit together, so
 * a success here means the order is paid — the app re-reads the order and
 * believes that, not this response.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to pay from your wallet.');

  const parsed = await readJson(request, body);
  if (!parsed.ok) {
    return apiError('BAD_REQUEST', firstIssueMessage(parsed.errors, 'We could not tell which order to pay for.'), parsed.errors);
  }

  const result = await payOrderFromWallet(user, parsed.data.orderNumber);
  if (!result.ok) {
    return apiError(result.reason === 'NOT_FOUND' ? 'NOT_FOUND' : 'CONFLICT', result.message);
  }
  return apiOk({ payment: { id: result.payment.id, state: result.payment.state } });
}
