'use client';

import { useActionState } from 'react';

import { submitReviewAction } from '@/app/_actions/reviews';
import { PremiumSelect } from '@/components/PremiumSelect';

type ReviewState = Awaited<ReturnType<typeof submitReviewAction>> | null;

export function ReviewForm({ productId }: { productId: string }) {
  const [state, action] = useActionState<ReviewState, FormData>(
    async (_, formData) => submitReviewAction(formData),
    null,
  );

  return (
    <form
      action={action}
      style={{
        display: 'grid',
        gap: 'var(--uk-space-4)',
        maxWidth: '42rem',
        padding: 'clamp(1rem, 3vw, 1.5rem)',
        border: '1px solid var(--uk-line)',
        borderRadius: 'var(--uk-radius-xl)',
        background: 'var(--uk-surface-glass-strong)',
        boxShadow: 'var(--uk-shadow-control)',
        backdropFilter: 'blur(14px)',
      }}
    >
      <input type="hidden" name="productId" value={productId} />

      <div className="uk-field">
        <label className="uk-label" htmlFor="review-rating">
          Rating
        </label>
        <PremiumSelect
          id="review-rating"
          name="rating"
          defaultValue="5"
          options={[
            { value: '5', label: '5 — Excellent' },
            { value: '4', label: '4 — Good' },
            { value: '3', label: '3 — Okay' },
            { value: '2', label: '2 — Poor' },
            { value: '1', label: '1 — Very poor' },
          ]}
          placeholder="Choose a rating"
          title="Choose your rating"
        />
      </div>

      <label className="uk-field">
        <span className="uk-label">Title</span>
        <input className="uk-input" name="title" maxLength={120} />
      </label>

      <label className="uk-field">
        <span className="uk-label">Review</span>
        <textarea className="uk-textarea" name="body" maxLength={2000} rows={5} />
      </label>

      <button className="uk-button uk-button--secondary uk-button--lg" type="submit">
        Submit review
      </button>

      {state?.message ? (
        <p className={state.ok ? 'uk-hint' : 'uk-error'} role="status">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
