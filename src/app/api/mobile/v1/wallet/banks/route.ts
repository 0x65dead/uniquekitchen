import { z } from 'zod';

import { currentUser } from '@/server/session';
import { apiError, apiOk, firstIssueMessage, readJson } from '@/server/mobile-api';
import { addBankAccount, listBanks } from '@/server/wallet';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Paystack's Nigerian bank list, for the add-account picker. */
export async function GET() {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to manage bank accounts.');
  try {
    return apiOk({ banks: await listBanks() });
  } catch {
    return apiError('UNAVAILABLE', 'We could not load the bank list. Try again in a moment.');
  }
}

const body = z.object({
  bankCode: z.string().trim().min(1).max(16),
  bankName: z.string().trim().min(1).max(120),
  accountNumber: z.string().trim().regex(/^\d{10}$/),
});

/**
 * Save a withdrawal account. The stored name is Paystack's resolve answer,
 * so the app can show whose account the number belongs to before any money
 * moves — the name the customer typed is never trusted or stored.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to manage bank accounts.');

  const parsed = await readJson(request, body);
  if (!parsed.ok) {
    return apiError('BAD_REQUEST', firstIssueMessage(parsed.errors, 'Check the bank and account number.'), parsed.errors);
  }

  const result = await addBankAccount(user, parsed.data);
  if (!result.ok) return apiError('UNAVAILABLE', result.message);
  return apiOk({ account: result.account });
}
