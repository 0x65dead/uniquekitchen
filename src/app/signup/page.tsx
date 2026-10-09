'use client';
import Link from 'next/link';
import { useActionState } from 'react';
import { registerAction } from '@/app/_actions/account';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import styles from './page.module.css';
export default function SignUpPage() {
  const [state, action] = useActionState(registerAction, IDLE_ACTION_STATE);
  return <div className="uk-container uk-container--narrow"><section className={`uk-card ${styles.card}`}><p className="uk-eyebrow">Account</p><h1>Create your account</h1><p>Save orders, addresses and your wishlist for later.</p><form action={action} className={styles.form}>
    <label>Full name<input name="fullName" autoComplete="name" required /></label>
    <label>Email<input name="email" type="email" autoComplete="email" required /></label>
    <label>Phone<input name="phone" type="tel" autoComplete="tel" placeholder="0803 123 4567" /></label>
    <label>Password<input name="password" type="password" autoComplete="new-password" minLength={10} required /><small>At least 10 characters.</small></label>
    {state.at !== null ? <p className={state.ok ? styles.success : styles.error} role={state.ok ? 'status' : 'alert'}>{state.message}</p> : null}
    <button className="uk-button uk-button--brass uk-button--lg" type="submit">Create account</button>
  </form><p className={styles.foot}>Already have an account? <Link href="/signin">Sign in</Link></p></section></div>;
}
