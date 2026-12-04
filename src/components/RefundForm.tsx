'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { requestRefundAction } from '@/app/_actions/admin';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import { formatAmount, formatNaira } from '@/lib/money';

import styles from './RefundForm.module.css';

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className="uk-button" type="submit" disabled={disabled || pending}>
      {pending ? 'Sending…' : 'Send refund'}
    </button>
  );
}

interface RefundFormProps {
  orderNumber: string;
  /** Money received against this order, less what has already gone back. */
  remainingKobo: number;
  /** True while a refund is waiting on Paystack. One at a time, DB-enforced. */
  refundPending: boolean;
}

/**
 * Send money back, from the desk.
 *
 * Three things the copy has to say, because each one is a call the order desk
 * would otherwise field:
 *
 *  - **A refund is not instant.** Paystack may return a pending refund and settle days
 *    later, after contacting the buyer for bank details. The button says
 *    "Send refund", not "Refund", and the result message distinguishes sent
 *    from settled.
 *  - **It does not restock.** A refund is a money event. If the goods are
 *    coming back, somebody still has to move the order to Returned.
 *  - **The ceiling is money received**, not the order total, so an order paid
 *    twice can be refunded twice over. The figure shown is the same one the
 *    server enforces.
 *
 * The amount is prefilled with the full remainder because a full refund is by
 * far the common case, and typing ₦168,000 into an empty box is where a typo
 * costs real money. It stays editable for the partial case.
 *
 * `max` on the input is a courtesy. `reserveRefund` re-derives the ceiling and
 * re-asserts it, because a number input is a hint to a person and not a
 * constraint on what gets posted.
 */
export default function RefundForm({
  orderNumber,
  remainingKobo,
  refundPending,
}: RefundFormProps) {
  const [state, action] = useActionState(requestRefundAction, IDLE_ACTION_STATE);
  const remainingNaira = remainingKobo / 100;
  const [amount, setAmount] = useState<string>(
    remainingKobo > 0 ? remainingNaira.toFixed(2) : '',
  );
  const [reason, setReason] = useState<string>('');

  if (refundPending) {
    return (
      <p className="uk-muted">
        A refund on this order is still with Paystack. Nothing more can be sent until it
        settles or is rejected — the history below updates when it does.
      </p>
    );
  }

  if (remainingKobo <= 0) {
    return (
      <p className="uk-muted">
        There is nothing left to refund on this order. Refunds are capped at the money
        actually received against it.
      </p>
    );
  }

  return (
    <form className={styles.form} action={action}>
      <input type="hidden" name="orderNumber" value={orderNumber} />

      <p className={styles.ceiling}>
        Up to <strong className="uk-numeric">{formatNaira(remainingKobo)}</strong> can be
        refunded.
      </p>

      <div className="uk-field">
        <label className="uk-label" htmlFor="amountNaira">
          Amount <span className="uk-hint">naira</span>
        </label>
        <input
          className="uk-input uk-numeric"
          id="amountNaira"
          name="amountNaira"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          max={remainingNaira}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          required
        />
        {amount === remainingNaira.toFixed(2) ? null : (
          <button
            className={styles.fill}
            type="button"
            onClick={() => setAmount(remainingNaira.toFixed(2))}
          >
            Refund the full {formatAmount(remainingKobo)}
          </button>
        )}
      </div>

      <div className="uk-field">
        <label className="uk-label" htmlFor="reason">
          Reason <span className="uk-hint">kept on the order history</span>
        </label>
        <textarea
          className="uk-textarea"
          id="reason"
          name="reason"
          rows={2}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Damaged on delivery, customer cancelled after payment…"
          required
        />
      </div>

      <p className={styles.warning}>
        Refunds can take several days to reach the customer&rsquo;s bank. This does not put
        the items back into stock — move the order to Returned if the goods are coming back.
      </p>

      <div aria-live="polite" role="status" className={styles.result}>
        {state.at === null ? null : (
          <p className={state.ok ? styles.ok : 'uk-error'}>{state.message}</p>
        )}
      </div>

      <SubmitButton disabled={amount.trim() === '' || reason.trim().length < 3} />
    </form>
  );
}
