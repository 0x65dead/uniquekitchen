'use client';

/**
 * Per-state delivery rows, for a product that does not exist yet.
 *
 * Nigeria has 37 states and a product typically has rules for two or three of
 * them, so this starts empty and the admin adds the ones that matter. Rendering
 * all 37 by default would mean scrolling past 34 blanks to find the two that
 * are real, and would post 34 empty rows for the server to discard.
 *
 * The rows post as repeated fields — five parallel `deliveryState`,
 * `deliveryFee`, `deliveryUnit`, `deliveryMin`, `deliveryMax` values — which is
 * what a set of repeated inputs serialises to and what `readDeliveryRules()`
 * expects. No index is encoded in the names, so removing the middle row does
 * not renumber the ones after it.
 *
 * Duration is entered in hours or days and stored in minutes. The unit is a
 * per-row choice because "2–3 hours to Katsina" and "5–7 days to Lagos" are
 * both true of the same product, and neither reads well in the other's unit.
 */

import { useCallback, useMemo, useRef, useState } from 'react';

import { NIGERIAN_STATES } from '@/lib/taxonomy';
import styles from './page.module.css';

export type DraftDeliveryRow = {
  key: string;
  state: string;
  fee: string;
  unit: 'hours' | 'days';
  min: string;
  max: string;
};

/** A row the server would accept: every field filled and min ≤ max. */
export function isCompleteRow(row: DraftDeliveryRow): boolean {
  const min = Number(row.min);
  const max = Number(row.max);
  return (
    row.state !== '' &&
    /^\d{1,10}(\.\d{1,2})?$/.test(row.fee) &&
    Number.isInteger(min) &&
    min > 0 &&
    Number.isInteger(max) &&
    max >= min
  );
}

/** The one-line complaint for a row that is not ready, or null if it is. */
export function rowProblem(row: DraftDeliveryRow): string | null {
  if (row.state === '') return 'Choose a state.';
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(row.fee)) return 'Enter the fee in naira, e.g. 2500.';
  const min = Number(row.min);
  const max = Number(row.max);
  if (!Number.isInteger(min) || min <= 0) return 'The shortest time must be at least 1.';
  if (!Number.isInteger(max) || max < min) return 'The longest time cannot be shorter than the shortest.';
  return null;
}

type Props = {
  rows: DraftDeliveryRow[];
  onChange: (rows: DraftDeliveryRow[]) => void;
};

export function DeliveryRowsField({ rows, onChange }: Props) {
  const nextKey = useRef(0);
  const [bulkFee, setBulkFee] = useState('');
  const [bulkUnit, setBulkUnit] = useState<'hours' | 'days'>('days');
  const [bulkMin, setBulkMin] = useState('2');
  const [bulkMax, setBulkMax] = useState('4');
  const [bulkStates, setBulkStates] = useState<string[]>([]);

  const used = useMemo(() => new Set(rows.map((row) => row.state).filter(Boolean)), [rows]);

  const makeKey = useCallback(() => {
    nextKey.current += 1;
    return `row-${nextKey.current}`;
  }, []);

  const addRow = useCallback(() => {
    onChange([
      ...rows,
      { key: makeKey(), state: '', fee: '', unit: 'days', min: '2', max: '4' },
    ]);
  }, [makeKey, onChange, rows]);

  const patch = useCallback(
    (key: string, change: Partial<DraftDeliveryRow>) => {
      onChange(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
    },
    [onChange, rows],
  );

  const remove = useCallback(
    (key: string) => {
      onChange(rows.filter((row) => row.key !== key));
    },
    [onChange, rows],
  );

  const applyBulk = useCallback(() => {
    const additions = bulkStates
      .filter((state) => !used.has(state))
      .map((state) => ({
        key: makeKey(),
        state,
        fee: bulkFee,
        unit: bulkUnit,
        min: bulkMin,
        max: bulkMax,
      }));
    if (additions.length === 0) return;
    onChange([...rows, ...additions]);
    setBulkStates([]);
  }, [bulkFee, bulkMax, bulkMin, bulkStates, bulkUnit, makeKey, onChange, rows, used]);

  return (
    <>
      {rows.length === 0 ? (
        <p className={styles.deliveryEmpty}>
          No per-state rules yet. Without one, this product is delivered on the standard zone
          rates for whichever state the customer is in.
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

          {rows.map((row, index) => {
            const problem = rowProblem(row);
            return (
              <div key={row.key} className={styles.deliveryRow}>
                <select
                  name="deliveryState"
                  aria-label={`Delivery state, row ${index + 1}`}
                  value={row.state}
                  onChange={(event) => patch(row.key, { state: event.target.value })}
                >
                  <option value="">Select a state</option>
                  {NIGERIAN_STATES.map((state) => (
                    <option
                      key={state}
                      value={state}
                      disabled={state !== row.state && used.has(state)}
                    >
                      {state}
                    </option>
                  ))}
                </select>

                <input
                  name="deliveryFee"
                  inputMode="decimal"
                  placeholder="2500"
                  aria-label={`Delivery fee, row ${index + 1}`}
                  value={row.fee}
                  onChange={(event) => patch(row.key, { fee: event.target.value })}
                />

                <select
                  name="deliveryUnit"
                  aria-label={`Duration unit, row ${index + 1}`}
                  value={row.unit}
                  onChange={(event) =>
                    patch(row.key, { unit: event.target.value === 'hours' ? 'hours' : 'days' })
                  }
                >
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </select>

                <input
                  name="deliveryMin"
                  type="number"
                  min="1"
                  step="1"
                  aria-label={`Fastest time, row ${index + 1}`}
                  value={row.min}
                  onChange={(event) => patch(row.key, { min: event.target.value })}
                />

                <input
                  name="deliveryMax"
                  type="number"
                  min="1"
                  step="1"
                  aria-label={`Slowest time, row ${index + 1}`}
                  value={row.max}
                  onChange={(event) => patch(row.key, { max: event.target.value })}
                />

                <button type="button" className={styles.danger} onClick={() => remove(row.key)}>
                  Remove
                </button>

                {problem === null ? null : (
                  <p className={styles.error} role="alert">
                    {problem}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className={styles.addRow}>
        <button type="button" onClick={addRow}>
          + Add state delivery
        </button>
      </div>

      <details className={styles.bulk}>
        <summary>Apply to multiple states</summary>
        <p className={styles.hint}>
          Adds one row per state, all with the same fee and window. Edit any of them afterwards.
          States that already have a row are skipped.
        </p>

        <div className={styles.grid}>
          <div className={styles.field}>
            <label htmlFor="bulk-fee">Fee (₦)</label>
            <input
              id="bulk-fee"
              inputMode="decimal"
              value={bulkFee}
              onChange={(event) => setBulkFee(event.target.value)}
              placeholder="2500"
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="bulk-unit">Unit</label>
            <select
              id="bulk-unit"
              value={bulkUnit}
              onChange={(event) => setBulkUnit(event.target.value === 'hours' ? 'hours' : 'days')}
            >
              <option value="hours">Hours</option>
              <option value="days">Days</option>
            </select>
          </div>

          <div className={styles.field}>
            <label htmlFor="bulk-min">Fastest</label>
            <input
              id="bulk-min"
              type="number"
              min="1"
              step="1"
              value={bulkMin}
              onChange={(event) => setBulkMin(event.target.value)}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="bulk-max">Slowest</label>
            <input
              id="bulk-max"
              type="number"
              min="1"
              step="1"
              value={bulkMax}
              onChange={(event) => setBulkMax(event.target.value)}
            />
          </div>
        </div>

        <div className={`${styles.field} ${styles.wide}`}>
          <label htmlFor="bulk-states">States</label>
          <select
            id="bulk-states"
            multiple
            size={8}
            value={bulkStates}
            onChange={(event) =>
              setBulkStates(Array.from(event.target.selectedOptions, (option) => option.value))
            }
          >
            {NIGERIAN_STATES.map((state) => (
              <option key={state} value={state} disabled={used.has(state)}>
                {state}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.addRow}>
          <button type="button" onClick={applyBulk} disabled={bulkStates.length === 0}>
            Add {bulkStates.length === 0 ? '' : `${bulkStates.length} `}rows
          </button>
        </div>
      </details>
    </>
  );
}
