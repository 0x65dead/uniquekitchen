'use client';

/**
 * Per-state delivery, for a product that already exists.
 *
 * Unlike the create form, each row here is its own form posting to its own
 * server action. That is the right shape once the product has an id: a fee
 * correction for Kano saves on its own, immediately, without re-submitting the
 * whole product, and a failure on one row cannot lose an edit on another.
 *
 * Duration is entered in hours or days and stored in minutes. Minutes are
 * canonical because "2–3 hours" is a real answer that whole days cannot express
 * — and because a string like "2-3 hours" cannot be compared, summed or sorted,
 * so it is never what sits in the column.
 *
 * A state with no row here is not undeliverable. It falls through to the global
 * `delivery_zones` rates, which is what every product did before this table
 * existed and what most products should keep doing.
 */

import { useActionState, useState } from 'react';

import {
  removeDeliveryRuleAction,
  saveDeliveryRuleAction,
} from '@/app/_actions/admin-catalogue';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import { NIGERIAN_STATES } from '@/lib/taxonomy';
import styles from './page.module.css';

export type DeliveryRuleView = {
  state: string;
  feeNaira: string;
  unit: 'hours' | 'days';
  min: number;
  max: number;
  window: string;
};

function Feedback({ ok, message, at }: { ok: boolean; message: string; at: number | null }) {
  if (at === null) return null;
  return (
    <p role={ok ? 'status' : 'alert'} className={ok ? styles.success : styles.error}>
      {message}
    </p>
  );
}

/** One saved rule: editable in place, removable. */
function RuleRow({ productId, rule }: { productId: string; rule: DeliveryRuleView }) {
  const [saveState, saveAction, savePending] = useActionState(
    saveDeliveryRuleAction,
    IDLE_ACTION_STATE,
  );
  const [removeState, removeAction, removePending] = useActionState(
    removeDeliveryRuleAction,
    IDLE_ACTION_STATE,
  );

  // One form, two submit buttons. `formAction` lets Remove post to a different
  // server action than Save without a second form, which matters because the
  // row is a grid and a nested form would break the column alignment.
  return (
    <form action={saveAction} className={styles.deliveryRow} data-state={rule.state}>
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="deliveryState" value={rule.state} />

      <span className={styles.deliveryState}>{rule.state}</span>

      <input
        name="deliveryFee"
        inputMode="decimal"
        defaultValue={rule.feeNaira}
        aria-label={`Delivery fee to ${rule.state}`}
      />

      <select name="deliveryUnit" defaultValue={rule.unit} aria-label={`Unit for ${rule.state}`}>
        <option value="hours">Hours</option>
        <option value="days">Days</option>
      </select>

      <input
        name="deliveryMin"
        type="number"
        min="1"
        step="1"
        defaultValue={rule.min}
        aria-label={`Fastest time to ${rule.state}`}
      />

      <input
        name="deliveryMax"
        type="number"
        min="1"
        step="1"
        defaultValue={rule.max}
        aria-label={`Slowest time to ${rule.state}`}
      />

      <span className={styles.rowButtons}>
        <button type="submit" disabled={savePending}>
          {savePending ? '…' : 'Save'}
        </button>
        <button
          type="submit"
          formAction={removeAction}
          className={styles.danger}
          disabled={removePending}
        >
          {removePending ? '…' : 'Remove'}
        </button>
      </span>

      <p className={`${styles.hint} ${styles.rowNote}`}>Currently quoted as {rule.window}.</p>
      <div className={styles.rowNote}>
        <Feedback {...saveState} />
        <Feedback {...removeState} />
      </div>
    </form>
  );
}

export function DeliveryRuleTable({
  productId,
  rules,
}: {
  productId: string;
  rules: DeliveryRuleView[];
}) {
  const [state, action, pending] = useActionState(saveDeliveryRuleAction, IDLE_ACTION_STATE);
  const [adding, setAdding] = useState(false);

  const used = new Set(rules.map((rule) => rule.state));
  const available = NIGERIAN_STATES.filter((entry) => !used.has(entry));

  return (
    <>
      {rules.length === 0 ? (
        <p className={styles.deliveryEmpty}>
          No per-state rules. This product is delivered on the standard zone rates everywhere.
        </p>
      ) : (
        <div className={styles.deliveryRows}>
          <div className={`${styles.deliveryRow} ${styles.deliveryHead}`} aria-hidden="true">
            <span>State</span>
            <span>Fee (₦)</span>
            <span>Unit</span>
            <span>Fastest</span>
            <span>Slowest</span>
            <span />
          </div>

          {rules.map((rule) => (
            <RuleRow key={rule.state} productId={productId} rule={rule} />
          ))}
        </div>
      )}

      {adding && available.length > 0 ? (
        <form action={action} className={`${styles.deliveryRow} ${styles.deliveryAdd}`}>
          <input type="hidden" name="productId" value={productId} />

          <select name="deliveryState" defaultValue="" required aria-label="State">
            <option value="" disabled>
              Choose…
            </option>
            {available.map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </select>

          <input name="deliveryFee" inputMode="decimal" placeholder="2500" required aria-label="Fee" />

          <select name="deliveryUnit" defaultValue="days" aria-label="Unit">
            <option value="hours">Hours</option>
            <option value="days">Days</option>
          </select>

          <input
            name="deliveryMin"
            type="number"
            min="1"
            step="1"
            defaultValue="2"
            required
            aria-label="Fastest"
          />
          <input
            name="deliveryMax"
            type="number"
            min="1"
            step="1"
            defaultValue="4"
            required
            aria-label="Slowest"
          />

          <button type="submit" disabled={pending}>
            {pending ? '…' : 'Add'}
          </button>
        </form>
      ) : null}

      <div className={styles.addRow}>
        {available.length === 0 ? (
          <p className={styles.hint}>Every state has a rule.</p>
        ) : (
          <button type="button" onClick={() => setAdding((current) => !current)}>
            {adding ? 'Cancel' : '+ Add state delivery'}
          </button>
        )}
      </div>

      <Feedback {...state} />
    </>
  );
}
