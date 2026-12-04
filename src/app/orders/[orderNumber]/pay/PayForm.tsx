'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { beginPayment } from '@/app/_actions/payment';
import { IDLE_ACTION_STATE } from '@/lib/action-state';

import styles from './page.module.css';

interface PayFormProps {
  orderNumber: string;
  amountLabel: string;
  /** 'test' while the server holds Paystack test keys, 'live' otherwise. */
  environment: 'test' | 'live';
  /** "Paystack". Named in the copy so the customer sees the truth. */
  providerLabel: string;
}

/**
 * The one payment option: Pay with Paystack.
 *
 * There is deliberately no method chooser and no card field. Paystack's
 * hosted page is where the customer picks card, bank transfer or USSD and
 * enters their details — a chooser here would be a promise this page cannot
 * keep, and card data must never touch this site. The form posts only the
 * order number; the amount comes from the order row on the server.
 */
export function PayForm({ orderNumber, amountLabel, environment, providerLabel }: PayFormProps) {
  const [state, action] = useActionState(beginPayment, IDLE_ACTION_STATE);

  return (
    <form action={action} className={`uk-card ${styles.panel}`}>
      <input type="hidden" name="orderNumber" value={orderNumber} />

      <p className={styles.methodDetail}>
        {providerLabel} will show you every way to pay that is available for this order — card,
        bank transfer or USSD — on the next page.
      </p>

      {state.at !== null && !state.ok ? (
        <p className={styles.error} role="alert">
          {state.message}
        </p>
      ) : null}

      {environment === 'test' ? (
        <p className={styles.sandbox}>
          Test mode. No money moves, and the page on the next step accepts {providerLabel}’s test
          cards only.
        </p>
      ) : null}

      <SubmitButton amountLabel={amountLabel} providerLabel={providerLabel} />

      <p className={styles.leaving}>
        The next page is {providerLabel}’s. You will come back here automatically once you are done.
      </p>
    </form>
  );
}

/**
 * Split out so `useFormStatus` reads *this* form's pending state. Payment is
 * the one button on the site where a double-press has a cost, so it disables
 * the moment it is pressed and says why it is busy.
 */
function SubmitButton({ amountLabel, providerLabel }: { amountLabel: string; providerLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className="uk-button uk-button--brass uk-button--lg uk-button--block"
      disabled={pending}
    >
      {pending ? 'Taking you to the payment page…' : `Pay ${amountLabel} with ${providerLabel}`}
    </button>
  );
}
