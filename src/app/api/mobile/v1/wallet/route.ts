import { currentUser } from '@/server/session';
import { apiError, apiOk } from '@/server/mobile-api';
import {
  getWallet,
  listBankAccounts,
  listWalletTransactions,
  listWithdrawals,
} from '@/server/wallet';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The wallet, whole: balance, the customer's dedicated account number,
 * recent movements, saved bank accounts and recent refunds to bank.
 *
 * Signed-in only — a wallet belongs to an account, and a guest has none.
 * Reading it provisions what is missing (Paystack customer, then the
 * dedicated account), so the first read may legitimately answer
 * `dvaStatus: 'PENDING'` with no number yet.
 */
export async function GET() {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to see your wallet.');

  const [wallet, transactions, bankAccounts, withdrawals] = await Promise.all([
    getWallet(user),
    listWalletTransactions(user.id, 50),
    listBankAccounts(user.id),
    listWithdrawals(user.id, 20),
  ]);

  return apiOk({
    wallet: {
      balanceKobo: wallet.balanceKobo,
      currency: wallet.currency,
      configured: wallet.configured,
      accountNumber: wallet.accountNumber,
      accountName: wallet.accountName,
      bankName: wallet.bankName,
      dvaStatus: wallet.dvaStatus,
    },
    transactions: transactions.map((t) => ({
      id: t.id,
      kind: t.kind,
      amountKobo: t.amountKobo,
      balanceAfterKobo: t.balanceAfterKobo,
      referenceId: t.referenceId,
      note: t.note,
      createdAt: t.createdAt,
    })),
    bankAccounts,
    withdrawals: withdrawals.map((w) => ({
      id: w.id,
      amountKobo: w.amountKobo,
      status: w.status,
      reference: w.reference,
      createdAt: w.createdAt,
    })),
  });
}
