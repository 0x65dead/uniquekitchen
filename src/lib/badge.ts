/**
 * Where the state model meets the design system.
 *
 * `StateTone` has five values because that is how many distinct things an order
 * status can mean to the person reading it. The badge component has four
 * modifiers, because a plain `.uk-badge` already says "neutral" and a fifth
 * modifier would have to invent a colour that means the same as no colour.
 *
 * So the mapping is deliberately not one-to-one, and it lives here — in one
 * pure function — rather than inline in each page. Two pages rendering the same
 * order status in different colours is exactly the kind of drift that makes a
 * queue harder to scan than a plain list would have been.
 */

import type { StateTone } from '@/lib/order-state';

const MODIFIER: Record<StateTone, string> = {
  neutral: '',
  progress: 'uk-badge--info',
  positive: 'uk-badge--success',
  warning: 'uk-badge--warning',
  negative: 'uk-badge--danger',
};

export function badgeClass(tone: StateTone): string {
  return `uk-badge ${MODIFIER[tone]}`.trim();
}
