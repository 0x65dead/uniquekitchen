'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { payOrderWithWallet } from '@/app/_actions/wallet';
import { IDLE_ACTION_STATE } from '@/lib/action-state';

import styles from './page.module.css';

/**
 * Pay this order from the wallet balance. One tap, no redirect: the debit
 * and the order's PAID transition are one transaction on the server, so
 * success here means the order really is paid — and the action sends the
 * customer back to the order page to see it.
 */
export function WalletPayForm({
  orderNumber,
  amountLabel,
}: {
  orderNumber: string;
  amountLabel: string;
}) {
  const [state, action] = useActionState(payOrderWithWallet, IDLE_ACTION_STATE);
  return (
    <form action={action}>
      <input type="hidden" name="orderNumber" value={orderNumber} />
      {state.at !== null && !state.ok ? (
        <p className={styles.error} role="alert">
          {state.message}
        </p>
      ) : null}
      <Submit amountLabel={amountLabel} />
    </form>
  );
}

function Submit({ amountLabel }: { amountLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className="uk-button uk-button--brass uk-button--lg uk-button--block"
      disabled={pending}
    >
      {pending ? 'Paying from your wallet…' : `Pay ${amountLabel} from wallet`}
    </button>
  );
}
