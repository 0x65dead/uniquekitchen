'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { signInAction } from '@/app/_actions/auth';
import { IDLE_ACTION_STATE } from '@/lib/action-state';

import styles from './SignInForm.module.css';

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button className="uk-button uk-button--block uk-button--lg" type="submit" disabled={pending}>
      {pending ? 'Signing in…' : 'Sign in'}
    </button>
  );
}

/**
 * The sign-in form.
 *
 * A real `<form>` posting to a server action: it works before the bundle
 * arrives, and the browser's own password manager recognises it because the
 * fields are ordinary inputs with the autocomplete tokens managers look for.
 *
 * The error is rendered in a live region rather than as a bare paragraph.
 * Submitting moves no focus, so a screen reader user who gets it wrong would
 * otherwise be told nothing at all.
 */
export default function SignInForm({ next }: { next: string }) {
  const [state, action] = useActionState(signInAction, IDLE_ACTION_STATE);

  return (
    <form className={`uk-stack ${styles.form}`} action={action} noValidate>
      <input type="hidden" name="next" value={next} />

      <div className="uk-field">
        <label className="uk-label" htmlFor="signin-email">
          Email address
        </label>
        <input
          className="uk-input"
          id="signin-email"
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          // The first field on a page whose only purpose is this form.
          autoFocus
        />
      </div>

      <div className="uk-field">
        <label className="uk-label" htmlFor="signin-password">
          Password
        </label>
        <input
          className="uk-input"
          id="signin-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>

      <div aria-live="polite" role="status">
        {state.at !== null && !state.ok ? <p className="uk-error">{state.message}</p> : null}
      </div>

      <SubmitButton />
    </form>
  );
}
