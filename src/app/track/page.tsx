'use client';

import { useActionState } from 'react';

import { trackOrderAction } from '@/app/_actions/track';

import styles from './page.module.css';

type TrackState = Awaited<ReturnType<typeof trackOrderAction>> | null;

export default function TrackPage() {
  const [state, action] = useActionState<TrackState, FormData>(
    async (_, fd) => trackOrderAction(fd),
    null,
  );

  return (
    <div className={styles.page}>
      <div className="uk-container">
        <section className={styles.card}>
          <img className={styles.art} src="/images/delivery-rider.svg" alt="" aria-hidden="true" />
          <h1>Track your order</h1>
          <p>Enter the order number from your confirmation email on the device used to place it.</p>
          <form className={styles.form} action={action}>
            <input name="orderNumber" placeholder="UK-14092026-1" autoComplete="off" required />
            <button className="uk-button" type="submit">Find order</button>
          </form>
          {state?.message ? <p className={styles.message} role="alert">{state.message}</p> : null}
          <div className={styles.steps} aria-hidden="true">
            <span data-done>1 · Enter your number</span>
            <span>2 · We find your order</span>
            <span>3 · Follow it home</span>
          </div>
        </section>
      </div>
    </div>
  );
}
