'use client';

import { useActionState, useEffect, useRef, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

import { submitKitchenEnquiry } from '@/app/_actions/kitchen';
import {
  APPLIANCE_CHOICES,
  LAYOUT_CHOICES,
  MATERIAL_CHOICES,
  STYLE_CHOICES,
  TIMELINE_CHOICES,
  type Choice,
} from '@/lib/kitchen';
import { idleKitchenState, type KitchenEnquiryState } from '@/lib/kitchen-state';
import { NIGERIAN_STATES } from '@/lib/taxonomy';

import styles from './KitchenEnquiryForm.module.css';

/**
 * The made-to-measure enquiry form: eight questions, one page.
 *
 * Two decisions are load-bearing.
 *
 * **Radio cards, not dropdowns.** Every fixed-choice question renders as a grid
 * of tappable cards. That is the better mobile control — all options visible,
 * a large target, no native picker sheet — and it also sidesteps a React 19 bug
 * that has already cost this codebase a silent dead button. React resets a form
 * once its action completes, restoring each control to its *attribute* default;
 * it rewrites an input's `value`/`checked` attribute on every render, but marks
 * a `<select>`'s option `defaultSelected` only at mount. So selects snap back
 * after a failed submit and inputs do not. One select survives here, for the 37
 * Nigerian states, and it carries the same fix `CheckoutForm` uses.
 *
 * **It works without JavaScript.** The action is a real form submission, the
 * server echoes every answer back into `defaultValue`/`defaultChecked`, and
 * errors render server-side. JavaScript only adds the pending state on the
 * button.
 */

interface RadioGroupProps<V extends string> {
  name: string;
  legend: string;
  /** Shown under the legend. Explains what the answer is used for. */
  hint?: string;
  choices: readonly Choice<V>[];
  state: KitchenEnquiryState;
  required?: boolean;
  columns?: 'two' | 'one';
}

function RadioGroup<V extends string>({
  name,
  legend,
  hint,
  choices,
  state,
  required = false,
  columns = 'two',
}: RadioGroupProps<V>) {
  const error = state.errors[name];
  const chosen = state.values[name] ?? '';
  const describedBy = [error ? `${name}-error` : null, hint ? `${name}-hint` : null]
    .filter(Boolean)
    .join(' ');

  return (
    <fieldset className={styles.group} aria-describedby={describedBy || undefined}>
      <legend className={styles.legend}>
        {legend}
        {required ? null : <span className={styles.optional}> (optional)</span>}
      </legend>
      {hint ? (
        <p className="uk-hint" id={`${name}-hint`}>
          {hint}
        </p>
      ) : null}
      <div className={styles.choices} data-columns={columns}>
        {choices.map((choice) => (
          // No `required` attribute, deliberately. These inputs are visually
          // hidden 1px controls, and a browser asked to block submission on
          // one has nowhere to anchor its "Please select one of these
          // options" bubble: measured in Chrome, the submit is cancelled, the
          // hidden input takes focus, and the customer sees *nothing at all*
          // happen when they tap Send. The requirement is enforced by the
          // schema instead, which answers with a styled message the fieldset
          // already points at through aria-describedby. The legend still says
          // which questions are optional, so nothing is hidden from anyone.
          //
          // The label wraps the whole card so all 56px of it is a tap target.
          // That also puts the hint inside the label, which would otherwise
          // make the accessible name "Straight run One wall of units." and
          // announce the card twice. `aria-labelledby` outranks the wrapping
          // label, so the name stays the choice and the hint becomes its
          // description — which is what a hint is.
          <label className={styles.choice} key={choice.value}>
            <input
              className={styles.choiceInput}
              type="radio"
              name={name}
              value={choice.value}
              defaultChecked={chosen === choice.value}
              aria-labelledby={`${name}-${choice.value}-label`}
              aria-describedby={choice.hint ? `${name}-${choice.value}-hint` : undefined}
            />
            <span className={styles.choiceBody}>
              <span className={styles.choiceLabel} id={`${name}-${choice.value}-label`}>
                {choice.label}
              </span>
              {choice.hint ? (
                <span className={styles.choiceHint} id={`${name}-${choice.value}-hint`}>
                  {choice.hint}
                </span>
              ) : null}
            </span>
          </label>
        ))}
      </div>
      {error ? (
        <p className="uk-error" id={`${name}-error`}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

interface FieldProps {
  name: string;
  label: string;
  state: KitchenEnquiryState;
  type?: string;
  inputMode?: 'text' | 'tel' | 'email' | 'numeric';
  autoComplete?: string;
  hint?: string;
  placeholder?: string;
  required?: boolean;
  suffix?: string;
}

function Field({
  name,
  label,
  state,
  type = 'text',
  inputMode,
  autoComplete,
  hint,
  placeholder,
  required = false,
  suffix,
}: FieldProps) {
  const error = state.errors[name];
  const describedBy = error ? `${name}-error` : hint ? `${name}-hint` : undefined;

  return (
    <div className="uk-field">
      <label className="uk-label" htmlFor={name}>
        {label}
        {required ? null : <span className={styles.optional}> (optional)</span>}
      </label>
      <div className={suffix ? styles.withSuffix : undefined}>
        <input
          className="uk-input"
          id={name}
          name={name}
          type={type}
          inputMode={inputMode}
          autoComplete={autoComplete}
          placeholder={placeholder}
          required={required}
          defaultValue={state.values[name] ?? ''}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
        />
        {suffix ? <span className={styles.suffix} aria-hidden="true">{suffix}</span> : null}
      </div>
      {hint && !error ? (
        <p className="uk-hint" id={`${name}-hint`}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="uk-error" id={`${name}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SubmitButton(): ReactNode {
  const { pending } = useFormStatus();
  return (
    <button className="uk-button uk-button--lg uk-button--block" type="submit" disabled={pending}>
      {pending ? 'Sending your request…' : 'Send my request'}
    </button>
  );
}

export function KitchenEnquiryForm() {
  const [state, action] = useActionState(submitKitchenEnquiry, idleKitchenState);
  const stateRef = useRef<HTMLSelectElement>(null);
  const chosenState = state.values.state ?? '';

  // Keep the one remaining select's *attribute* default in step with what was
  // chosen, for the reason set out in the component note above and at length in
  // `CheckoutForm`. Without this, a submit that fails validation snaps the state
  // back to "Select your state" while every other answer stays put.
  useEffect(() => {
    const select = stateRef.current;
    if (!select) return;
    for (const option of select.options) option.defaultSelected = option.value === chosenState;
    if (select.value !== chosenState) select.value = chosenState;
  }, [chosenState, state.at]);

  const stateError = state.errors.state;

  return (
    <form className={styles.form} action={action}>
      <RadioGroup
        name="layout"
        legend="1. What shape is the kitchen?"
        hint="Pick the closest one. Nothing is final until it has been measured."
        choices={LAYOUT_CHOICES}
        state={state}
        required
      />

      <fieldset className={styles.group}>
        <legend className={styles.legend}>
          2. Roughly how big is the space?
          <span className={styles.optional}> (optional)</span>
        </legend>
        <p className="uk-hint">
          In millimetres, as best you know — a tape measure along the wall is plenty. Exact
          measurements are taken and checked before anything is built.
        </p>
        <div className={styles.measurements}>
          <Field name="lengthMm" label="Length" state={state} inputMode="numeric" suffix="mm" placeholder="3200" />
          <Field name="widthMm" label="Width" state={state} inputMode="numeric" suffix="mm" placeholder="2400" />
          <Field name="heightMm" label="Ceiling height" state={state} inputMode="numeric" suffix="mm" placeholder="2700" />
        </div>
      </fieldset>

      <RadioGroup name="style" legend="3. Which look are you drawn to?" choices={STYLE_CHOICES} state={state} />

      <RadioGroup
        name="material"
        legend="4. What should the doors be made of?"
        hint="Each one wears and cleans differently. If you are unsure, say so and we will talk it through."
        choices={MATERIAL_CHOICES}
        state={state}
      />

      <fieldset className={styles.group}>
        <legend className={styles.legend}>
          5. What budget are you working to?
          <span className={styles.optional}> (optional)</span>
        </legend>
        <p className="uk-hint">
          In naira, for the kitchen as a whole. A range is fine, and leaving it blank is fine too —
          it only helps us suggest materials that fit what you had in mind.
        </p>
        <div className={styles.budget}>
          <Field name="budgetMinNaira" label="From" state={state} inputMode="numeric" suffix="₦" placeholder="1,500,000" />
          <Field name="budgetMaxNaira" label="Up to" state={state} inputMode="numeric" suffix="₦" placeholder="3,000,000" />
        </div>
      </fieldset>

      <RadioGroup
        name="timeline"
        legend="6. When would you like it fitted?"
        choices={TIMELINE_CHOICES}
        state={state}
        columns="one"
      />

      <fieldset className={styles.group} aria-describedby="appliances-hint">
        <legend className={styles.legend}>
          7. Which appliances should we leave space for?
          <span className={styles.optional}> (optional)</span>
        </legend>
        <p className="uk-hint" id="appliances-hint">
          Tick anything that has to fit. Add anything unusual in the notes below.
        </p>
        <div className={styles.choices} data-columns="two">
          {APPLIANCE_CHOICES.map((appliance) => (
            <label className={styles.choice} key={appliance}>
              <input
                className={styles.choiceInput}
                type="checkbox"
                name="appliances"
                value={appliance}
                defaultChecked={state.appliances.includes(appliance)}
              />
              <span className={styles.choiceBody}>
                <span className={styles.choiceLabel}>{appliance}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>8. How do we reach you?</legend>
        <div className={styles.contact}>
          <Field name="contactName" label="Your name" state={state} autoComplete="name" required />
          <Field
            name="contactPhone"
            label="Phone number"
            state={state}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            hint="So a designer can call you back. For example 0803 123 4567."
            required
          />
          <Field
            name="contactEmail"
            label="Email"
            state={state}
            type="email"
            inputMode="email"
            autoComplete="email"
            hint="Only if you would rather have drawings by email."
          />

          <div className="uk-field">
            <label className="uk-label" htmlFor="state">
              State<span className={styles.optional}> (optional)</span>
            </label>
            <select
              className="uk-select"
              id="state"
              name="state"
              ref={stateRef}
              defaultValue={chosenState}
              aria-invalid={stateError ? 'true' : undefined}
              aria-describedby={stateError ? 'state-error' : 'state-hint'}
            >
              <option value="">Choose your state</option>
              {NIGERIAN_STATES.map((nigerianState) => (
                <option key={nigerianState} value={nigerianState}>
                  {nigerianState}
                </option>
              ))}
            </select>
            {stateError ? (
              <p className="uk-error" id="state-error">
                {stateError}
              </p>
            ) : (
              <p className="uk-hint" id="state-hint">
                Where the kitchen is, so we know who can come and measure.
              </p>
            )}
          </div>

          <Field name="city" label="Town or area" state={state} autoComplete="address-level2" />

          <div className="uk-field">
            <label className="uk-label" htmlFor="notes">
              Anything else we should know
              <span className={styles.optional}> (optional)</span>
            </label>
            <textarea
              className="uk-textarea"
              id="notes"
              name="notes"
              rows={4}
              maxLength={2000}
              defaultValue={state.values.notes ?? ''}
              placeholder="A window over the sink, a door that opens inwards, a colour you have in mind…"
              aria-invalid={state.errors.notes ? 'true' : undefined}
              aria-describedby={state.errors.notes ? 'notes-error' : undefined}
            />
            {state.errors.notes ? (
              <p className="uk-error" id="notes-error">
                {state.errors.notes}
              </p>
            ) : null}
          </div>
        </div>
      </fieldset>

      <div className={styles.submit}>
        <p aria-live="polite" className={state.message ? 'uk-error' : 'uk-visually-hidden'}>
          {state.message}
        </p>
        <SubmitButton />
        <p className="uk-hint">
          Your answers go to our design team, and you get a reference number to quote when you talk
          to us about them.
        </p>
      </div>
    </form>
  );
}
