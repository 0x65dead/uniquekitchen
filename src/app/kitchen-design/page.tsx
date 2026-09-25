import type { Metadata } from 'next';

import { KitchenEnquiryForm } from './KitchenEnquiryForm';
import styles from './page.module.css';

/**
 * Made-to-measure kitchens — enquiry page.
 *
 * This is the interim version of what the brief plans as the Design Studio in
 * Phase 4. It exists now because nine places on this site link to
 * `/kitchen-design` — the homepage hero, the centre tab of the mobile bar, the
 * empty-category escape hatch, and the recovery link on the 404 page itself —
 * and every one of them returned a 404. A flagship call to action that leads
 * nowhere is not a Phase 4 problem.
 *
 * What it does *not* do is invent the parts that are not built. There is no
 * price, no lead time, no delivery promise, no testimonial and no gallery of
 * work, because nothing in this system holds any of those. The steps below are
 * the real `kitchen_status` workflow from the schema, written out in plain
 * words, and the form writes a real row to `kitchen_requests` with a real
 * `KQ-DDMMYYYY-N` reference.
 *
 * Photo upload is deliberately absent — see DECISIONS D11.
 */

export const metadata: Metadata = {
  title: 'Made-to-measure kitchens',
  description:
    'Tell us about your kitchen in eight short questions. A designer measures the room, draws the layout and sends you a written quote.',
};

/**
 * The customer-facing half of the `kitchen_status` enum, in order. This is the
 * workflow the database already models, not a marketing funnel invented for the
 * page — which is why no step carries a duration. Timings depend on the job and
 * on the showroom's diary, and this system knows neither.
 */
const STEPS = [
  {
    title: 'You send this enquiry',
    body: 'Eight short questions. You get a reference number straight away.',
  },
  {
    title: 'A designer calls you',
    body: 'To go through what you have written and arrange a time to visit.',
  },
  {
    title: 'We measure the room',
    body: 'Properly, on site — walls are rarely as square as they look.',
  },
  {
    title: 'We draw your kitchen',
    body: 'A layout built around your appliances, your doors and your windows.',
  },
  {
    title: 'You get a written quote',
    body: 'Itemised, against the measured drawing. You decide from there.',
  },
  {
    title: 'We build and install it',
    body: 'Made to the approved drawing, then fitted in your home.',
  },
] as const;

export default function KitchenDesignPage() {
  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <div className="uk-container uk-container--narrow">
          <p className="uk-eyebrow">Made to measure</p>
          <h1 className={styles.title}>A kitchen built for your room, not for a catalogue</h1>
          <p className="uk-lede">
            Answer eight short questions about your space, your style and your budget. A designer
            measures the room, draws the layout around it and comes back to you with a written
            quote.
          </p>
        </div>
      </header>

      <section className={`uk-container uk-container--narrow ${styles.section}`} aria-labelledby="how">
        <h2 className={styles.sectionTitle} id="how">
          How it works
        </h2>
        <ol className={styles.steps}>
          {STEPS.map((step, index) => (
            <li className={styles.step} key={step.title}>
              <span className={styles.stepNumber} aria-hidden="true">
                {index + 1}
              </span>
              <span className={styles.stepBody}>
                <span className={styles.stepTitle}>{step.title}</span>
                <span className={styles.stepText}>{step.body}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className={`uk-hint ${styles.stepsNote}`}>
          We have not put timings on these steps, because they depend on the size of the job and on
          when we can get to you. The designer who calls you will give you real dates.
        </p>
      </section>

      <section className={`uk-container uk-container--narrow ${styles.section}`} aria-labelledby="enquiry">
        <h2 className={styles.sectionTitle} id="enquiry">
          Tell us about your kitchen
        </h2>
        <p className={styles.formIntro}>
          Only the shape of the room, your name and a phone number are needed. Everything else helps
          us come back with something closer to what you want, but you can leave it blank and tell
          the designer instead.
        </p>
        <KitchenEnquiryForm />
      </section>
    </div>
  );
}
