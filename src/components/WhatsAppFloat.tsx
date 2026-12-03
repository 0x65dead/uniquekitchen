import { brandConfig } from '@/lib/config';

import styles from './WhatsAppFloat.module.css';

/**
 * The floating WhatsApp / get-a-quote button.
 *
 * High-value pieces (a fitted kitchen, a full dining set) are rarely bought
 * cold — people want to ask a person first. Product pages already offer
 * WhatsApp per item; this is the same door, store-wide, for a quote or a
 * question. It renders only when a support phone is configured, exactly like
 * the product-page button, so there is never a dead button on the storefront.
 */
export function WhatsAppFloat() {
  const brand = brandConfig();
  if (!brand.supportPhone) return null;

  const digits = brand.supportPhone.replace(/\D/g, '');
  if (!digits) return null;
  const international = digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
  const message = "Hi Unique Kitchen, I'd like to ask a question / get a quote.";
  const href = `https://wa.me/${international}?text=${encodeURIComponent(message)}`;

  return (
    <a className={styles.float} href={href} target="_blank" rel="noreferrer" aria-label="Chat with us on WhatsApp — ask a question or get a quote">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5s.8 1.9.8 2c.1.1.1.3 0 .5-.3.6-.6.8-.4 1.2.7 1.2 1.5 2 2.6 2.6.3.2.5.1.7-.1l.9-1c.2-.3.4-.2.7-.1l2 .9c.3.2.5.3.6.4 0 .1 0 .7-.2 1.2Z"
        />
      </svg>
      <span>WhatsApp us</span>
    </a>
  );
}
