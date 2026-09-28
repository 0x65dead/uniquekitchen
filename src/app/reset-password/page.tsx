'use client';
import Link from 'next/link'; import { useSearchParams } from 'next/navigation'; import { Suspense, useActionState } from 'react'; import { resetPasswordAction } from '@/app/_actions/account'; import { IDLE_ACTION_STATE } from '@/lib/action-state'; import styles from './page.module.css';
function ResetPasswordForm(){const params=useSearchParams();const token=params.get('token')??'';const [state,action]=useActionState(resetPasswordAction,IDLE_ACTION_STATE);return <div className="uk-container uk-container--narrow"><section className={`uk-card ${styles.card}`}><p className="uk-eyebrow">Account recovery</p><h1>Choose a new password</h1><form action={action} className={styles.form}><input type="hidden" name="token" value={token}/><label>New password<input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>{state.at!==null?<p className={state.ok?'':'error'} role={state.ok?'status':'alert'}>{state.message}</p>:null}{state.ok&&state.at!==null?<Link className="uk-button uk-button--brass" href="/signin">Sign in</Link>:<button className="uk-button uk-button--brass" type="submit">Update password</button>}</form></section></div>}

/*
 * `useSearchParams` opts a client component out of static prerendering, and
 * Next aborts the export if that happens with nothing to render in the
 * meantime. The boundary is not decoration: the token lives in the query
 * string, so the shell below is genuinely what a visitor sees for the instant
 * before the URL is readable. It mirrors the card so the page does not jump.
 */
export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="uk-container uk-container--narrow">
          <section className={`uk-card ${styles.card}`}>
            <p className="uk-eyebrow">Account recovery</p>
            <h1>Choose a new password</h1>
          </section>
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
