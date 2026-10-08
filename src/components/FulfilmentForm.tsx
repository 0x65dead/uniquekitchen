'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { advanceFulfilmentAction } from '@/app/_actions/admin';
import { PremiumSelect } from '@/components/PremiumSelect';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import { FULFILMENT_STATE_LABELS, type FulfilmentState } from '@/lib/order-state';

import styles from './FulfilmentForm.module.css';

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className="uk-button" type="submit" disabled={disabled || pending}>
      {pending ? 'Updating…' : 'Update status'}
    </button>
  );
}

interface FulfilmentFormProps {
  orderNumber: string;
  current: FulfilmentState;
  /** Exactly the states this order may move to now. May be empty. */
  allowed: FulfilmentState[];
  trackingNumber: string | null;
}

/**
 * Move one order along.
 *
 * The dropdown lists only `allowedFulfilmentTargets`, so an impossible
 * transition is never offered — but the server re-derives that list and
 * re-asserts it, because a narrowed `<select>` is a courtesy to the person
 * using it and not a control over what gets posted.
 *
 * The tracking field appears only for SHIPPED. It is the one step where the
 * number exists and the one email that quotes it, and a field that is present
 * but meaningless on five other steps invites somebody to fill it in and
 * wonder why nothing happened.
 */
export default function FulfilmentForm({
  orderNumber,
  current,
  allowed,
  trackingNumber,
}: FulfilmentFormProps) {
  const [state, action] = useActionState(advanceFulfilmentAction, IDLE_ACTION_STATE);
  const [target, setTarget] = useState<string>(allowed[0] ?? '');

  if (allowed.length === 0) {
    return (
      <p className="uk-muted">
        {FULFILMENT_STATE_LABELS[current]} is final — this order cannot move any further.
      </p>
    );
  }

  return (
    <form className={styles.form} action={action}>
      <input type="hidden" name="orderNumber" value={orderNumber} />

      <div className="uk-field">
        <label className="uk-label" htmlFor="to">
          Move to
        </label>
        <PremiumSelect
          id="to"
          name="to"
          value={target}
          options={allowed.map((state_) => ({
            value: state_,
            label: FULFILMENT_STATE_LABELS[state_],
          }))}
          placeholder="Choose a status"
          title="Choose the next order status"
          onChange={setTarget}
        />
      </div>

      {target === 'SHIPPED' ? (
        <div className="uk-field">
          <label className="uk-label" htmlFor="trackingNumber">
            Tracking number <span className="uk-hint">optional</span>
          </label>
          <input
            className="uk-input"
            id="trackingNumber"
            name="trackingNumber"
            type="text"
            defaultValue={trackingNumber ?? ''}
            placeholder="Courier's consignment number"
          />
        </div>
      ) : null}

      <div className="uk-field">
        <label className="uk-label" htmlFor="note">
          Note{' '}
          <span className="uk-hint">
            {target === 'CANCELLED'
              ? 'shown to the customer in the cancellation email'
              : 'internal, kept on the order history'}
          </span>
        </label>
        <textarea className="uk-textarea" id="note" name="note" rows={2} maxLength={500} />
      </div>

      <div aria-live="polite" role="status" className={styles.result}>
        {state.at === null ? null : (
          <p className={state.ok ? styles.ok : 'uk-error'}>{state.message}</p>
        )}
      </div>

      <SubmitButton disabled={target === ''} />
    </form>
  );
}
