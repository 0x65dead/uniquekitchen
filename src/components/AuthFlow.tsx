'use client';

/**
 * The sign-in flow — the same step flow as the Android app, so a customer who
 * has used one has already used the other:
 *
 *   Welcome → (phone) → Code
 *           → (email) → Password → Forgot → Check your email
 *                     ↘ Create account (the password step's other mode)
 *
 * Every step is a view of this one component rather than a route, because the
 * thing a customer does when one step fails is try the neighbouring one, and
 * that should not be a navigation. The work itself is unchanged: email +
 * password still post to `signInAction`, registration to `registerAction`,
 * reset to `requestResetAction`, Google still starts at
 * `/api/auth/google/start`, and the phone steps call the same
 * `/api/mobile/v1/auth/phone/*` endpoints the app calls — they set the same
 * `uk_session` cookie this site already uses (`verifyLoginCode` ends in the
 * same `startSession`), so a phone sign-in here is an ordinary sign-in.
 */

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';

import { signInAction } from '@/app/_actions/auth';
import { registerAction, requestResetAction } from '@/app/_actions/account';
import { IDLE_ACTION_STATE } from '@/lib/action-state';

import styles from './AuthFlow.module.css';

type Step = 'welcome' | 'code' | 'email' | 'password' | 'forgot' | 'checkEmail';
type Channel = 'sms' | 'whatsapp';

/** Mirrors `EMAIL_PATTERN` in the Android SignInViewModel. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Mirrors `phoneSchema` in src/lib/validation.ts: same acceptance, same normalisation. */
function normaliseNgPhone(raw: string): string | null {
  const stripped = raw.replace(/[\s()-]/g, '');
  if (!/^(\+?234|0)?[7-9][01]\d{8}$/.test(stripped)) return null;
  const digits = stripped.replace(/^\+?234/, '').replace(/^0/, '');
  return `+234${digits}`;
}

const PHONE_ERROR = 'Enter a valid Nigerian phone number, for example 0803 123 4567';
/** The server's one generic verify answer, mirrored as Android mirrors it. */
const CODE_ERROR = 'That code is not valid. Request a new code and try again.';

interface PhoneApiError {
  message: string;
  fields?: Record<string, string>;
}

async function postPhone(path: string, body: unknown): Promise<{ ok: boolean; error?: PhoneApiError }> {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data: unknown = await response.json().catch(() => null);
    if (response.ok) return { ok: true };
    const error = (data as { error?: PhoneApiError } | null)?.error;
    return {
      ok: false,
      error: {
        message: error?.message ?? 'Something went wrong. Please try again.',
        fields: error?.fields,
      },
    };
  } catch {
    return { ok: false, error: { message: 'Something went wrong. Please try again.' } };
  }
}

function EnvelopeIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function ChatIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

export default function AuthFlow({
  next,
  brandName,
  startAtSignup = false,
}: {
  next: string;
  brandName: string;
  startAtSignup?: boolean;
}) {
  const [step, setStep] = useState<Step>(startAtSignup ? 'email' : 'welcome');
  const [mode, setMode] = useState<'signin' | 'signup'>(startAtSignup ? 'signup' : 'signin');
  const [note, setNote] = useState<string | null>(null);

  // Phone steps.
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [channel, setChannel] = useState<Channel>('sms');
  const [phoneBusy, setPhoneBusy] = useState<Channel | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resendLeft, setResendLeft] = useState(0);
  const normalisedPhone = normaliseNgPhone(phone);

  // Email / password steps.
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const emailValid = EMAIL_PATTERN.test(email.trim());

  const [signInState, signInDispatch] = useActionState(signInAction, IDLE_ACTION_STATE);
  const [registerState, registerDispatch] = useActionState(registerAction, IDLE_ACTION_STATE);
  const [resetState, resetDispatch] = useActionState(requestResetAction, IDLE_ACTION_STATE);

  // Registration creates no session on purpose (see registerAction): like the
  // app, land back on the password step in sign-in mode carrying its message.
  // Render-time adjustment (the React docs pattern for reacting to another
  // state value) rather than an effect.
  const [seenRegisterAt, setSeenRegisterAt] = useState<number | null>(null);
  if (registerState.at !== null && registerState.at !== seenRegisterAt) {
    setSeenRegisterAt(registerState.at);
    if (registerState.ok) {
      setNote(registerState.message);
      setMode('signin');
      setStep('password');
    }
  }

  // A sent reset link moves to the check-email step, as in the app.
  const [seenResetAt, setSeenResetAt] = useState<number | null>(null);
  if (resetState.at !== null && resetState.at !== seenResetAt) {
    setSeenResetAt(resetState.at);
    if (resetState.ok) setStep('checkEmail');
  }

  // Resend countdown on the code step: 60 seconds, UI-side only — the
  // server's rate limiter is the real rule and its answer is shown verbatim.
  useEffect(() => {
    if (step !== 'code' || resendLeft <= 0) return;
    const timer = setTimeout(() => setResendLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [step, resendLeft]);

  async function requestCode(chosen: Channel) {
    if (normalisedPhone === null) {
      setPhoneError(PHONE_ERROR);
      return;
    }
    setPhoneError(null);
    setPhoneBusy(chosen);
    const result = await postPhone('/api/mobile/v1/auth/phone/request-code', {
      phone,
      channel: chosen,
    });
    setPhoneBusy(null);
    if (!result.ok) {
      setPhoneError(result.error?.fields?.phone ?? result.error?.message ?? PHONE_ERROR);
      return;
    }
    setChannel(chosen);
    setCode('');
    setCodeError(null);
    setResendLeft(60);
    setStep('code');
  }

  async function verifyCode() {
    setVerifying(true);
    setCodeError(null);
    const result = await postPhone('/api/mobile/v1/auth/phone/verify', { phone, code });
    setVerifying(false);
    if (!result.ok) {
      // A failed verify clears the field, so a wrong code cannot be
      // re-guessed straight into the attempt limit — same as the app. The
      // server's message is shown verbatim (its 401 answer is the one
      // generic sentence for wrong/expired/exhausted codes).
      setCode('');
      setCodeError(result.error?.fields?.code ?? result.error?.message ?? CODE_ERROR);
      return;
    }
    // The cookie is set; a full navigation lets the server see it and lands
    // exactly where a password sign-in lands.
    window.location.assign(next);
  }

  const googleHref = `/api/auth/google/start?next=${encodeURIComponent(next)}`;

  return (
    <div className={styles.flow}>
      {step === 'welcome' ? (
        <>
          <header className={styles.band}>
            <p className={styles.wordmark}>{brandName}</p>
          </header>
          <section className={styles.sheet}>
            <div className={styles.banner}>
              <img src="/images/delivery-rider.svg" alt="" aria-hidden="true" className={styles.bannerArt} />
              <p>
                <strong>Kitchenware delivered to your door</strong>
                <span>Delivered across Kano and other states.</span>
              </p>
            </div>

            <h1 className={styles.headline}>Welcome!</h1>
            <p className={styles.sub}>
              Sign in to track your orders, save addresses and check out faster.
            </p>

            <div className="uk-field">
              <label className="uk-label" htmlFor="auth-phone">
                Phone number
              </label>
              <div className={styles.phoneRow}>
                <span className={styles.prefix}>+234</span>
                <input
                  className="uk-input"
                  id="auth-phone"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="0803 123 4567"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              </div>
              <p className="uk-hint">+234 · Nigeria</p>
              {phoneError ? <p className="uk-error">{phoneError}</p> : null}
            </div>

            <button
              type="button"
              className={styles.pillGreen}
              disabled={phoneBusy !== null}
              onClick={() => requestCode('whatsapp')}
            >
              {phoneBusy === 'whatsapp' ? 'Sending…' : 'WhatsApp'}
            </button>
            <button
              type="button"
              className={styles.pillOutline}
              disabled={phoneBusy !== null}
              onClick={() => requestCode('sms')}
            >
              {phoneBusy === 'sms' ? 'Sending…' : 'SMS'}
            </button>

            <p className={styles.divider}>
              <span>or with</span>
            </p>

            <a className={styles.pillOutline} href={googleHref}>
              Continue with Google
            </a>
            <button
              type="button"
              className={styles.pillGreen}
              onClick={() => {
                setMode('signin');
                setStep('email');
              }}
            >
              Continue with email
            </button>
            <Link className={styles.pillOutline} href={next}>
              Continue as guest
            </Link>

            {/* No Terms/Privacy pages exist yet (see SiteFooter): the line is
                the app's, rendered as text rather than links to nowhere. */}
            <p className={styles.terms}>
              By continuing you agree to our <u>Terms of Service</u> and <u>Privacy Policy</u>.
            </p>
          </section>
        </>
      ) : null}

      {step === 'code' ? (
        <section className={styles.stepSheet}>
          <button type="button" className={styles.back} onClick={() => setStep('welcome')} aria-label="Back">
            ←
          </button>
          <p className={styles.iconCircle}>
            <ChatIcon />
          </p>
          <h1 className={styles.headline}>Enter the code</h1>
          <p className={styles.sub}>
            We sent a 6-digit code by {channel === 'whatsapp' ? 'WhatsApp' : 'SMS'} to{' '}
            {normalisedPhone ?? phone}. It expires in 10 minutes.
          </p>
          <div className="uk-field">
            <label className="uk-label" htmlFor="auth-code">
              6-digit code
            </label>
            <input
              className={`uk-input ${styles.codeInput}`}
              id="auth-code"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>
          <div aria-live="polite" role="status">
            {codeError ? <p className="uk-error">{codeError}</p> : null}
          </div>
          <button
            type="button"
            className={code.length === 6 && !verifying ? styles.pillGreen : styles.pillDisabled}
            disabled={code.length !== 6 || verifying}
            onClick={verifyCode}
          >
            {verifying ? 'Checking…' : 'Verify'}
          </button>
          <p className={styles.resend}>
            Didn’t get it?{' '}
            <button
              type="button"
              className={styles.textButton}
              disabled={resendLeft > 0 || phoneBusy !== null}
              onClick={() => requestCode(channel)}
            >
              {resendLeft > 0 ? `Resend code in ${resendLeft}s` : 'Resend code'}
            </button>
          </p>
          <p className={styles.resend}>
            <button
              type="button"
              className={styles.textButton}
              disabled={phoneBusy !== null}
              onClick={() => requestCode(channel === 'whatsapp' ? 'sms' : 'whatsapp')}
            >
              Send by {channel === 'whatsapp' ? 'SMS' : 'WhatsApp'} instead
            </button>
          </p>
        </section>
      ) : null}

      {step === 'email' ? (
        <section className={styles.stepSheet}>
          <button type="button" className={styles.back} onClick={() => setStep('welcome')} aria-label="Back">
            ←
          </button>
          <p className={styles.iconCircle}>
            <EnvelopeIcon />
          </p>
          <h1 className={styles.headline}>Let’s start with your email</h1>
          <p className={styles.sub}>
            We’ll check if you already have an account. If not, we’ll create a new one.
          </p>
          <div className="uk-field">
            <label className="uk-label" htmlFor="auth-email">
              Email
            </label>
            <input
              className="uk-input"
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <button
            type="button"
            className={emailValid ? styles.pillGreen : styles.pillDisabled}
            disabled={!emailValid}
            onClick={() => setStep('password')}
          >
            Continue
          </button>
        </section>
      ) : null}

      {step === 'password' ? (
        <section className={styles.stepSheet}>
          <button type="button" className={styles.back} onClick={() => setStep('email')} aria-label="Back">
            ←
          </button>
          <p className={styles.iconCircle}>
            <LockIcon />
          </p>
          {mode === 'signin' ? (
            <>
              <h1 className={styles.headline}>Welcome back! Enter your password</h1>
              <p className={styles.sub}>Signing in as {email}</p>
              {note ? <p className={styles.note}>{note}</p> : null}
              <form action={signInDispatch} noValidate>
                <input type="hidden" name="next" value={next} />
                <input type="hidden" name="email" value={email} />
                <div className="uk-field">
                  <label className="uk-label" htmlFor="auth-password">
                    Password
                  </label>
                  <div className={styles.passwordRow}>
                    <input
                      className="uk-input"
                      id="auth-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                    />
                    <button
                      type="button"
                      className={styles.eye}
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>
                <div aria-live="polite" role="status">
                  {signInState.at !== null && !signInState.ok ? (
                    <p className="uk-error">{signInState.message}</p>
                  ) : null}
                </div>
                <button type="submit" className={styles.pillGreen}>
                  Log in
                </button>
              </form>
              <p className={styles.forgotRow}>
                <button type="button" className={styles.textButton} onClick={() => setStep('forgot')}>
                  Forgot your password?
                </button>
              </p>
              <p className={styles.resend}>
                New to {brandName}?{' '}
                <button type="button" className={styles.textButton} onClick={() => setMode('signup')}>
                  Create one
                </button>
              </p>
            </>
          ) : (
            <>
              <h1 className={styles.headline}>Create your account</h1>
              <p className={styles.sub}>New account for {email}. We’ll create it with the details below.</p>
              <form action={registerDispatch} noValidate>
                <input type="hidden" name="email" value={email} />
                <div className="uk-field">
                  <label className="uk-label" htmlFor="auth-name">
                    Full name
                  </label>
                  <input className="uk-input" id="auth-name" name="fullName" autoComplete="name" required />
                </div>
                <div className="uk-field">
                  <label className="uk-label" htmlFor="auth-signup-phone">
                    Phone (optional)
                  </label>
                  <input
                    className="uk-input"
                    id="auth-signup-phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="0803 123 4567"
                  />
                </div>
                <div className="uk-field">
                  <label className="uk-label" htmlFor="auth-new-password">
                    Password
                  </label>
                  <div className={styles.passwordRow}>
                    <input
                      className="uk-input"
                      id="auth-new-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      minLength={10}
                      required
                    />
                    <button
                      type="button"
                      className={styles.eye}
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <p className="uk-hint">At least 10 characters.</p>
                </div>
                <div aria-live="polite" role="status">
                  {registerState.at !== null && !registerState.ok ? (
                    <p className="uk-error">{registerState.message}</p>
                  ) : null}
                </div>
                <button type="submit" className={styles.pillGreen}>
                  Create account
                </button>
              </form>
              <p className={styles.resend}>
                Already have an account?{' '}
                <button type="button" className={styles.textButton} onClick={() => setMode('signin')}>
                  Sign in
                </button>
              </p>
            </>
          )}
        </section>
      ) : null}

      {step === 'forgot' ? (
        <section className={styles.stepSheet}>
          <button type="button" className={styles.back} onClick={() => setStep('password')} aria-label="Back">
            ←
          </button>
          <p className={styles.iconCircle}>
            <LockIcon />
          </p>
          <h1 className={styles.headline}>Forgot your password?</h1>
          <p className={styles.sub}>
            Enter the email for your account and we’ll send you a link to set a new password.
          </p>
          <form action={resetDispatch} noValidate>
            <div className="uk-field">
              <label className="uk-label" htmlFor="auth-reset-email">
                Email
              </label>
              <input
                className="uk-input"
                id="auth-reset-email"
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div aria-live="polite" role="status">
              {resetState.at !== null && !resetState.ok ? (
                <p className="uk-error">{resetState.message}</p>
              ) : null}
            </div>
            <button type="submit" className={styles.pillGreen}>
              Send the link
            </button>
          </form>
        </section>
      ) : null}

      {step === 'checkEmail' ? (
        <section className={styles.stepSheet}>
          <p className={styles.iconCircle}>
            <EnvelopeIcon />
          </p>
          <h1 className={styles.headline}>Check your email</h1>
          <p className={styles.sub}>We’ve sent a password reset link to {email}. It expires after 60 minutes.</p>
          <button
            type="button"
            className={styles.pillGreen}
            onClick={() => {
              setMode('signin');
              setStep('password');
            }}
          >
            Go to login
          </button>
          <form action={resetDispatch}>
            <input type="hidden" name="email" value={email} />
            <button type="submit" className={styles.textButtonBlock}>
              Resend link
            </button>
          </form>
        </section>
      ) : null}
    </div>
  );
}
