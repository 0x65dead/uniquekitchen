import type { Metadata } from 'next';

import { SiteFooter } from '@/components/SiteFooter';

import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'Questions? — Unique Kitchen',
  description: 'How delivery is charged, how to pay, and how to check on your order afterwards.',
};

const FAQS = [
  {
    q: 'How is delivery charged?',
    a: 'You pay for your items online at checkout. The delivery fee itself is confirmed by our delivery partner after you order and before dispatch, so you know it before your order leaves us.',
  },
  {
    q: 'How do I pay?',
    a: 'Pay online at checkout. Your order is only marked paid once the payment provider verifies it, never just because a page says so.',
  },
  {
    q: 'Can I check on my order afterwards?',
    a: 'Yes. Your receipt carries your order number and a QR code you can use to verify the order and follow its progress.',
  },
];

export default function FaqPage() {
  return (
    <>
      <section className={styles.faq} aria-labelledby="faq-title">
        <div className="uk-container">
          <h1 id="faq-title">Questions?</h1>
          <div className={styles.faqPanel}>
            {FAQS.map((item) => (
              <details key={item.q} className={styles.faqItem}>
                <summary>{item.q}</summary>
                <p className={styles.faqAnswer}><strong>Ans.</strong> {item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
      <SiteFooter />
    </>
  );
}
