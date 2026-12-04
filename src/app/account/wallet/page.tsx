import type { Metadata } from 'next';
import Link from 'next/link';

import { formatDateTime } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import { requireUser } from '@/server/session';
import {
  getWallet,
  listBankAccounts,
  listBanks,
  listWalletTransactions,
  listWithdrawals,
} from '@/server/wallet';

import { AddBankForm, CopyAccountNumber, TopUpForm, WithdrawForm } from './WalletForms';

export const metadata: Metadata = {
  title: 'My wallet',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

const KIND_LABELS: Record<string, string> = {
  TOPUP_DVA: 'Bank transfer in',
  TOPUP_CARD: 'Card top-up',
  ORDER_PAYMENT: 'Order payment',
  ORDER_REFUND: 'Order refund',
  WITHDRAWAL: 'Refund to bank',
  WITHDRAWAL_REVERSAL: 'Withdrawal returned',
  ADJUSTMENT: 'Adjustment',
};

/**
 * The wallet: balance, the customer's own account number, and every
 * movement in and out.
 *
 * The account number is the feature. It is a real bank account (provided by
 * Paystack through its partner bank) that belongs to this customer alone —
 * a transfer to it from any bank app lands here as balance. It is shown
 * only once Paystack has actually assigned it; while assignment is pending
 * the page says so instead of showing a number that is not live yet.
 */
export default async function WalletPage() {
  const user = await requireUser();
  const [wallet, transactions, banks, accounts, withdrawals] = await Promise.all([
    getWallet(user),
    listWalletTransactions(user.id),
    listBanks().catch(() => []),
    listBankAccounts(user.id),
    listWithdrawals(user.id),
  ]);

  return (
    <div className="uk-container uk-container--narrow">
      <p className="uk-eyebrow">Account</p>
      <h1>My wallet</h1>

      <section className="uk-card" style={{ padding: '1rem', marginBottom: '1rem' }}>
        <p style={{ margin: 0 }}>Wallet balance</p>
        <p style={{ fontSize: '2rem', fontWeight: 800, margin: '0.25rem 0' }}>
          {formatNaira(wallet.balanceKobo)}
        </p>
        {!wallet.configured ? (
          <p>
            Online payments are not set up on this server yet, so the wallet cannot take money
            yet. Your balance is safe and unchanged.
          </p>
        ) : wallet.accountNumber ? (
          <>
            <p>
              Add money any time by transferring to your own account number — from any bank app:
            </p>
            <p style={{ fontSize: '1.4rem', fontWeight: 700, letterSpacing: '0.05em' }}>
              {wallet.bankName} · {wallet.accountNumber}
            </p>
            <CopyAccountNumber accountNumber={wallet.accountNumber} />
            <p style={{ fontSize: '0.9em' }}>
              Transfers usually land within a few minutes. The money appears here as balance —
              spend it on orders, or refund it to your bank below.
            </p>
          </>
        ) : (
          <p>
            Your personal account number is being set up with our payment partner. Check back in a
            few minutes — it will appear here, and it is yours alone.
          </p>
        )}
      </section>

      {wallet.configured ? (
        <section className="uk-card" style={{ padding: '1rem', marginBottom: '1rem' }}>
          <h2 style={{ marginTop: 0 }}>Add money by card</h2>
          <p>Rather not transfer? Top up now with a card or bank transfer on Paystack’s page.</p>
          <TopUpForm />
        </section>
      ) : null}

      <section className="uk-card" style={{ padding: '1rem', marginBottom: '1rem' }}>
        <h2 style={{ marginTop: 0 }}>Refund to bank</h2>
        <p>
          Move your balance back to your own bank account. We check the account name with the bank
          before saving it, so you always see whose account a number really is.
        </p>
        <WithdrawForm accounts={accounts} balanceKobo={wallet.balanceKobo} />
        {accounts.length > 0 ? <hr /> : null}
        <h3>Add a bank account</h3>
        <AddBankForm banks={banks} />
        {withdrawals.length > 0 ? (
          <>
            <h3>Recent refunds to bank</h3>
            <ul>
              {withdrawals.map((w) => (
                <li key={w.id}>
                  {formatNaira(w.amountKobo)} — {w.status.toLowerCase()} —{' '}
                  {formatDateTime(new Date(w.createdAt))}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>

      <section className="uk-card" style={{ padding: '1rem' }}>
        <h2 style={{ marginTop: 0 }}>Wallet transactions</h2>
        {transactions.length === 0 ? (
          <p>No movements yet. Your first top-up will appear here.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th align="left">Date</th>
                  <th align="left">What</th>
                  <th align="right">Amount</th>
                  <th align="right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((t) => (
                  <tr key={t.id}>
                    <td>{formatDateTime(new Date(t.createdAt))}</td>
                    <td>
                      {KIND_LABELS[t.kind] ?? t.kind}
                      {t.referenceId && t.kind === 'ORDER_PAYMENT' ? (
                        <>
                          {' — '}
                          <Link href={`/orders/${t.referenceId}`}>{t.referenceId}</Link>
                        </>
                      ) : null}
                    </td>
                    <td align="right">
                      {t.amountKobo >= 0 ? '+' : '−'}
                      {formatNaira(Math.abs(t.amountKobo))}
                    </td>
                    <td align="right">{formatNaira(t.balanceAfterKobo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
