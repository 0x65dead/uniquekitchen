'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { addWalletBank, topUpWallet, withdrawFromWallet } from '@/app/_actions/wallet';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import type { NigerianBank } from '@/server/paystack/transfers';
import type { WalletBankAccountView } from '@/server/wallet';

/** Copy the dedicated account number — the one interaction this page exists for. */
export function CopyAccountNumber({ accountNumber }: { accountNumber: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="uk-button uk-button--secondary"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(accountNumber);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? 'Copied ✓' : 'Copy account number'}
    </button>
  );
}

function PendingButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="uk-button uk-button--brass" disabled={pending}>
      {pending ? pendingLabel : label}
    </button>
  );
}

function ActionMessage({ state }: { state: { ok: boolean; message: string; at: number | null } }) {
  if (state.at === null || !state.message) return null;
  return (
    <p role={state.ok ? 'status' : 'alert'} style={{ color: state.ok ? 'inherit' : 'crimson' }}>
      {state.message}
    </p>
  );
}

export function TopUpForm() {
  const [state, action] = useActionState(topUpWallet, IDLE_ACTION_STATE);
  return (
    <form action={action} style={{ display: 'grid', gap: '0.5rem' }}>
      <label>
        Amount (₦)
        <input name="amount" inputMode="decimal" placeholder="5,000" required style={{ display: 'block', width: '100%' }} />
      </label>
      <ActionMessage state={state} />
      <PendingButton label="Add money with Paystack" pendingLabel="Taking you to Paystack…" />
    </form>
  );
}

export function AddBankForm({ banks }: { banks: NigerianBank[] }) {
  const [state, action] = useActionState(addWalletBank, IDLE_ACTION_STATE);
  const [bankCode, setBankCode] = useState('');
  const bankName = banks.find((b) => b.code === bankCode)?.name ?? '';
  return (
    <form action={action} style={{ display: 'grid', gap: '0.5rem' }}>
      <label>
        Bank
        <select
          name="bankCode"
          value={bankCode}
          onChange={(e) => setBankCode(e.target.value)}
          required
          style={{ display: 'block', width: '100%' }}
        >
          <option value="">Choose your bank…</option>
          {banks.map((b) => (
            <option key={b.code} value={b.code}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <input type="hidden" name="bankName" value={bankName} />
      <label>
        Account number
        <input
          name="accountNumber"
          inputMode="numeric"
          placeholder="0123456789"
          maxLength={10}
          required
          style={{ display: 'block', width: '100%' }}
        />
      </label>
      <ActionMessage state={state} />
      <PendingButton label="Save bank account" pendingLabel="Checking the account…" />
    </form>
  );
}

export function WithdrawForm({
  accounts,
  balanceKobo,
}: {
  accounts: WalletBankAccountView[];
  balanceKobo: number;
}) {
  const [state, action] = useActionState(withdrawFromWallet, IDLE_ACTION_STATE);
  if (accounts.length === 0) return null;
  return (
    <form action={action} style={{ display: 'grid', gap: '0.5rem' }}>
      <label>
        Refund to
        <select name="bankAccountId" required style={{ display: 'block', width: '100%' }}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.bankName} — {a.accountNumber} ({a.accountName})
            </option>
          ))}
        </select>
      </label>
      <label>
        Amount (₦)
        <input
          name="amount"
          inputMode="decimal"
          placeholder="5,000"
          required
          style={{ display: 'block', width: '100%' }}
        />
      </label>
      <p style={{ margin: 0, fontSize: '0.9em' }}>
        Balance: ₦{(balanceKobo / 100).toLocaleString('en-NG')}. Withdrawals are limited to
        ₦200,000 a day and ₦500,000 a month.
      </p>
      <ActionMessage state={state} />
      <PendingButton label="Refund to bank" pendingLabel="Sending…" />
    </form>
  );
}
