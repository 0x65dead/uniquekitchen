'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { beginPayment } from '@/app/_actions/payment';
import { IDLE_ACTION_STATE } from '@/lib/action-state';

import styles from './page.module.css';

export interface PayMethod {
  id: string;
  name: string;
  detail: string;
}

interface PayFormProps {
  orderNumber: string;
  amountLabel: string;
  methods: PayMethod[];
  environment: 'sandbox' | 'production';
}

/**
 * Method chooser.
 *
 * Radios rather than a `<select>`: three options with a line of explanation
 * each read better as a list, and it sidesteps React 19's form reset, which
 * restores a select to its *attribute* default after every action round-trip.
 * Radios carry `defaultChecked` on the element React re-renders, so they
 * survive.
 */
export function PayForm({ orderNumber, amountLabel, methods, environment }: PayFormProps) {
  const [state, action] = useActionState(beginPayment, IDLE_ACTION_STATE);

  return (
    <form action={action} className={`uk-card ${styles.panel}`}>
      <input type="hidden" name="orderNumber" value={orderNumber} />

      <div className={styles.ninField}>
        <label htmlFor="nin">NIN</label>
        <input id="nin" name="nin" inputMode="numeric" autoComplete="off" maxLength={11} pattern="[0-9]{11}" required aria-describedby="nin-help" />
        <small id="nin-help">Your 11-digit National Identification Number is sent securely to dLocal for this payment and is not stored by Unique Kitchen.</small>
      </div>

      <fieldset className={styles.fieldset}>
        <legend className={styles.panelTitle}>How would you like to pay?</legend>

        <ul className={styles.methods}>
          {methods.map((method, index) => (
            <li key={method.id || 'any'}>
              <label className={styles.method}>
                <input
                  type="radio"
                  name="paymentMethodId"
                  value={method.id}
                  defaultChecked={index === 0}
                  className={styles.radio}
                />
                <span className={styles.methodBody}>
                  <span className={styles.methodName}>{method.name}</span>
                  <span className={styles.methodDetail}>{method.detail}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      {state.at !== null && !state.ok ? (
        <p className={styles.error} role="alert">
          {state.message}
        </p>
      ) : null}

      {environment === 'sandbox' ? (
        <p className={styles.sandbox}>
          Test mode. No money moves, and the card form on the next page accepts dLocal’s sandbox
          test cards only.
        </p>
      ) : null}

      <SubmitButton amountLabel={amountLabel} />

      <p className={styles.leaving}>
        The next page is dLocal’s. You will come back here automatically once you are done.
      </p>
    </form>
  );
}

/**
 * Split out so `useFormStatus` reads *this* form's pending state. Payment is
 * the one button on the site where a double-press has a cost, so it disables
 * the moment it is pressed and says why it is busy.
 */
function SubmitButton({ amountLabel }: { amountLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className="uk-button uk-button--brass uk-button--lg uk-button--block"
      disabled={pending}
    >
      {pending ? 'Taking you to dLocal…' : `Pay ${amountLabel}`}
    </button>
  );
}
