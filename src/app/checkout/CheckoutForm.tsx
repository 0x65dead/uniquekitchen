'use client';

import { useActionState, useRef, type ReactNode, type Ref } from 'react';
import { useFormStatus } from 'react-dom';

import { checkoutAction } from '@/app/_actions/checkout';
import { PremiumSelect } from '@/components/PremiumSelect';
import type { CheckoutState } from '@/lib/checkout-state';
import { formatNaira } from '@/lib/money';
import { NIGERIAN_STATES } from '@/lib/taxonomy';

import styles from './CheckoutForm.module.css';

/**
 * The checkout form.
 *
 * One `<form>` spanning both columns, with two submit buttons: "Update
 * totals", which re-prices the summary against the delivery state and promo
 * code, and "Place order", which creates the order. "Update totals" comes
 * first in the DOM on purpose — it is therefore what the Enter key triggers,
 * so a stray return press in the address fields re-prices rather than buying
 * something.
 *
 * Everything works without JavaScript. Both buttons are real submits, the
 * server echoes back what was typed so a failed validation does not empty the
 * form, and the totals are server-computed either way. JavaScript adds one
 * thing: choosing a delivery state re-prices at once instead of waiting for
 * the button.
 */

interface CheckoutFormProps {
  initialState: CheckoutState;
  /** Server-rendered cart lines; the totals beneath them are client state. */
  items: ReactNode;
  /** Only signed-in customers have an address book to save into. */
  canSaveAddress: boolean;
  idempotencyKey: string;
}

/** `deliveryAddress.street` is a legal id but an awkward one. */
function fieldId(name: string): string {
  return name.replace(/\./g, '-');
}

interface FieldProps {
  name: string;
  label: string;
  state: CheckoutState;
  type?: string;
  autoComplete?: string;
  inputMode?: 'text' | 'tel' | 'email' | 'numeric';
  hint?: string;
  required?: boolean;
  placeholder?: string;
}

function Field({
  name,
  label,
  state,
  type = 'text',
  autoComplete,
  inputMode,
  hint,
  required = false,
  placeholder,
}: FieldProps) {
  const id = fieldId(name);
  const error = state.errors[name];
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className="uk-field">
      <label className="uk-label" htmlFor={id}>
        {label}
        {required ? null : <span className={styles.optional}> (optional)</span>}
      </label>
      <input
        className="uk-input"
        id={id}
        name={name}
        type={type}
        defaultValue={state.values[name] ?? ''}
        autoComplete={autoComplete}
        inputMode={inputMode}
        placeholder={placeholder}
        required={required}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
      />
      {hint && !error ? (
        <p className="uk-hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="uk-error" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * `formNoValidate` matters: re-pricing must work from a half-filled form.
 * Without it the browser would refuse to submit until every required field
 * was complete, and the customer could not see their delivery fee until they
 * had finished typing everything else.
 */
function UpdateTotalsButton({ buttonRef }: { buttonRef: Ref<HTMLButtonElement> }) {
  const { pending, data } = useFormStatus();
  const busy = pending && data?.get('intent') === 'quote';

  return (
    <button
      className={`uk-button uk-button--secondary ${styles.update}`}
      ref={buttonRef}
      type="submit"
      name="intent"
      value="quote"
      formNoValidate
      disabled={pending}
    >
      {busy ? 'Updating…' : 'Update totals'}
    </button>
  );
}

function PlaceOrderButton() {
  const { pending, data } = useFormStatus();
  const busy = pending && data?.get('intent') === 'place';

  return (
    <button
      className="uk-button uk-button--block uk-button--lg"
      type="submit"
      name="intent"
      value="place"
      disabled={pending}
    >
      {busy ? 'Placing your order…' : 'Place order'}
    </button>
  );
}

export function CheckoutForm({
  initialState,
  items,
  canSaveAddress,
  idempotencyKey,
}: CheckoutFormProps) {
  const [state, action] = useActionState(checkoutAction, initialState);
  const updateRef = useRef<HTMLButtonElement>(null);
  const { summary } = state;

  // With JavaScript, choosing a state re-prices at once. Without it, the same
  // button the customer can see does the same job.
  const repriceNow = () => updateRef.current?.click();

  const stateError = state.errors['deliveryAddress.state'];
  const chosenState = state.values['deliveryAddress.state'] ?? '';

  return (
    <form className={styles.layout} action={action}>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      {/* The whole money story, up front — not discovered in the sidebar or
          at the last step. Every figure is the server's own summary; the
          delivery line states the shop's real model (the partner confirms
          the fee, it is not charged online) instead of a placeholder fee. */}
      <div className={styles.payBanner} aria-label="What you pay">
        <img
          className={styles.payBannerArt}
          src="/images/scene-rider.svg"
          alt=""
          aria-hidden="true"
        />
        <div className={styles.payBannerBody}>
          <h2 className={styles.payBannerTitle}>Here&apos;s the deal, up front</h2>
          <dl className={styles.payBannerTotals}>
            <div>
              <dt>Subtotal</dt>
              <dd className="uk-numeric">{formatNaira(summary.subtotalKobo)}</dd>
            </div>
            {summary.discountKobo > 0 ? (
              <div>
                <dt>Discount</dt>
                <dd className="uk-numeric">−{formatNaira(summary.discountKobo)}</dd>
              </div>
            ) : null}
            <div>
              <dt>Delivery</dt>
              <dd>Not charged online — your delivery partner confirms the fee before dispatch</dd>
            </div>
            <div data-tone="total">
              <dt>Total to pay online</dt>
              <dd className="uk-numeric">{formatNaira(summary.totalKobo)}</dd>
            </div>
          </dl>
          <p className={styles.payBannerNote}>
            Nothing is charged until you confirm on the next step.
          </p>
        </div>
      </div>

      <div className={styles.fields}>
        <section className={styles.section} aria-labelledby="checkout-contact">
          <h2 className={styles.sectionTitle} id="checkout-contact">
            <span className={styles.step} aria-hidden="true">
              1
            </span>
            Contact
          </h2>
          <p className={styles.sectionNote}>
            Your receipt and every update about this order go to this address and number.
          </p>

          <div className={styles.grid}>
            <Field name="contactName" label="Full name" state={state} autoComplete="name" required />
            <Field
              name="contactEmail"
              label="Email"
              state={state}
              type="email"
              inputMode="email"
              autoComplete="email"
              required
            />
            <Field
              name="contactPhone"
              label="Phone"
              state={state}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              hint="For delivery updates, e.g. 0803 123 4567"
              required
            />
          </div>
        </section>

        <section className={styles.section} aria-labelledby="checkout-delivery">
          <h2 className={styles.sectionTitle} id="checkout-delivery">
            <span className={styles.step} aria-hidden="true">
              2
            </span>
            Delivery address
          </h2>

          <div className={styles.grid}>
            <Field
              name="deliveryAddress.fullName"
              label="Recipient name"
              state={state}
              autoComplete="shipping name"
              required
            />
            <Field
              name="deliveryAddress.phone"
              label="Recipient phone"
              state={state}
              type="tel"
              inputMode="tel"
              autoComplete="shipping tel"
              hint="Who the driver calls on arrival"
              required
            />
            <Field
              name="deliveryAddress.street"
              label="Street address"
              state={state}
              autoComplete="shipping street-address"
              placeholder="House number and street"
              required
            />
            <Field
              name="deliveryAddress.area"
              label="Area or landmark"
              state={state}
              autoComplete="shipping address-line2"
              placeholder="Estate, junction or nearest landmark"
            />
            <Field
              name="deliveryAddress.city"
              label="City or town"
              state={state}
              autoComplete="shipping address-level2"
              required
            />

            <div className="uk-field">
              <label className="uk-label" htmlFor="deliveryAddress-state">
                State
              </label>
              <PremiumSelect
                id="deliveryAddress-state"
                name="deliveryAddress.state"
                value={chosenState}
                options={NIGERIAN_STATES.map((name) => ({ value: name, label: name }))}
                placeholder="Select your state"
                title="Choose your delivery state"
                searchPlaceholder="Search Nigerian states…"
                autoComplete="shipping address-level1"
                required
                ariaInvalid={Boolean(stateError)}
                ariaDescribedBy={
                  stateError ? 'deliveryAddress-state-error' : 'deliveryAddress-state-hint'
                }
                onChange={repriceNow}
              />
              {stateError ? (
                <p className="uk-error" id="deliveryAddress-state-error">
                  {stateError}
                </p>
              ) : (
                <p className="uk-hint" id="deliveryAddress-state-hint">
                  Your delivery partner will confirm the service fee after the order is confirmed.
                </p>
              )}
            </div>

            <Field
              name="deliveryAddress.postalCode"
              label="Postcode"
              state={state}
              autoComplete="shipping postal-code"
              inputMode="numeric"
            />
          </div>

          {canSaveAddress ? (
            <label className={styles.checkbox}>
              <input
                type="checkbox"
                name="saveAddress"
                defaultChecked={state.values.saveAddress === 'on'}
              />
              <span>Save this address for next time</span>
            </label>
          ) : null}
        </section>

        <section className={styles.section} aria-labelledby="checkout-extras">
          <h2 className={styles.sectionTitle} id="checkout-extras">
            <span className={styles.step} aria-hidden="true">
              3
            </span>
            Promo code and notes
          </h2>

          <div className={styles.grid}>
            <Field name="promoCode" label="Promo code" state={state} placeholder="e.g. WELCOME10" />

            <div className={`uk-field ${styles.wide}`}>
              <label className="uk-label" htmlFor="notes">
                Delivery notes
                <span className={styles.optional}> (optional)</span>
              </label>
              <textarea
                className="uk-textarea"
                id="notes"
                name="notes"
                rows={3}
                maxLength={1000}
                defaultValue={state.values.notes ?? ''}
                placeholder="Gate code, best time to call, anything the driver should know"
              />
            </div>
          </div>

          <UpdateTotalsButton buttonRef={updateRef} />
        </section>
      </div>

      <aside className={styles.summary} aria-labelledby="checkout-summary">
        <div className={styles.summaryCard}>
          <h2 className={styles.summaryTitle} id="checkout-summary">
            Your order
          </h2>

          {items}

          {/* Announced, because these figures change when the state select
              does, and a sighted customer sees that happen. */}
          <dl className={styles.totals} aria-live="polite">
            <div className={styles.totalRow}>
              <dt>Subtotal</dt>
              <dd className="uk-numeric">{formatNaira(summary.subtotalKobo)}</dd>
            </div>

            {summary.discountKobo > 0 ? (
              <div className={styles.totalRow} data-tone="save">
                <dt>
                  Discount
                  {summary.appliedPromotionCode ? (
                    <span className={styles.code}> {summary.appliedPromotionCode}</span>
                  ) : null}
                </dt>
                <dd className="uk-numeric">−{formatNaira(summary.discountKobo)}</dd>
              </div>
            ) : null}

            <div className={styles.totalRow}>
              <dt>Delivery</dt>
              <dd>Not charged online</dd>
            </div>

            {summary.taxKobo > 0 ? (
              <div className={styles.totalRow}>
                <dt>{summary.taxLabel ?? 'Tax'}</dt>
                <dd className="uk-numeric">{formatNaira(summary.taxKobo)}</dd>
              </div>
            ) : null}

            <div className={styles.totalRow} data-tone="total">
              <dt>Total</dt>
              <dd className="uk-numeric">{formatNaira(summary.totalKobo)}</dd>
            </div>
          </dl>

          {summary.taxIncludedKobo > 0 ? (
            <p className={styles.fineprint}>
              Includes {formatNaira(summary.taxIncludedKobo)} {summary.taxLabel ?? 'tax'}.
            </p>
          ) : null}

          <p className={styles.fineprint}>
            Delivery is not charged online. After your order is confirmed, the delivery partner
            will contact you to confirm the destination and current service fee before dispatch.
          </p>

          {state.at && !state.ok && state.message ? (
            <p className={styles.error} role="alert">
              {state.message}
            </p>
          ) : null}

          <PlaceOrderButton />

          <p className={styles.fineprint}>
            You choose how to pay on the next step. Nothing is charged until you do.
          </p>
        </div>
      </aside>
    </form>
  );
}
