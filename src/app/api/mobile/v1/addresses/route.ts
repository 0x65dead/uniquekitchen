import { saveAddressSchema } from '@/lib/validation';
import { listAddresses, saveAddress } from '@/server/addresses';
import { readCatalogue } from '@/server/health';
import { currentUser } from '@/server/session';
import {
  apiError,
  apiOk,
  firstIssueMessage,
  readJson,
  serialiseAddress,
} from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** The customer's address book, default first. */
export async function GET() {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to use your saved addresses.');

  const addresses = await readCatalogue([], () => listAddresses(user.id));
  return apiOk({ addresses: addresses.map(serialiseAddress) });
}

/**
 * Save an address.
 *
 * Validated with `saveAddressSchema`, so the state must be one of the 37 the
 * delivery system knows — an address the app accepted but checkout could not
 * quote for would be worse than a rejected form.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to save an address.');

  const parsed = await readJson(request, saveAddressSchema);
  if (!parsed.ok) {
    return apiError('BAD_REQUEST', firstIssueMessage(parsed.errors), parsed.errors);
  }

  await saveAddress(user.id, parsed.data);
  const addresses = await listAddresses(user.id);
  return apiOk({ addresses: addresses.map(serialiseAddress) });
}
