import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';

import { MobileTapBar } from '@/components/MobileTapBar';
import { WhatsAppFloat } from '@/components/WhatsAppFloat';
import { RouteProgress } from '@/components/RouteProgress';
import { ScrollChrome } from '@/components/ScrollChrome';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';
import { SetupNotice } from '@/components/SetupNotice';
import { SiteHeader } from '@/components/SiteHeader';
import { ToastProvider } from '@/components/Toast';
import { brandConfig, publicConfig } from '@/lib/config';

import '@/styles/globals.css';
import styles from './layout.module.css';

/**
 * Absolute base for canonical links and Open Graph images.
 *
 * Returns undefined rather than throwing when the origin is unset or malformed:
 * a missing `NEXT_PUBLIC_APP_URL` should cost relative metadata, not the whole
 * render. The setup notice is what tells the operator to fix it.
 */
function metadataBase(): URL | undefined {
  if (!publicConfig.appUrl) return undefined;
  try {
    return new URL(publicConfig.appUrl);
  } catch {
    return undefined;
  }
}

const brand = brandConfig();

export const metadata: Metadata = {
  metadataBase: metadataBase(),
  title: {
    default: `${brand.name} — ${brand.tagline}`,
    template: `%s · ${brand.name}`,
  },
  description:
    'Fitted kitchens and cabinetry, beds, room décor, fabrics and home electronics for Nigerian homes. Prices in naira; delivery confirmed by our partner after you order.',
  applicationName: brand.name,
  formatDetection: { telephone: false },
  openGraph: {
    type: 'website',
    siteName: brand.name,
    locale: 'en_NG',
    images: [{ url: '/brand/og-default.jpg', width: 1200, height: 630, alt: `${brand.name} — ${brand.tagline}` }],
  },
  robots: { index: true, follow: true },
  icons: {
    icon: [{ url: '/brand/favicon.svg', type: 'image/svg+xml' }, { url: '/brand/favicon-32.png', sizes: '32x32', type: 'image/png' }, { url: '/brand/favicon-48.png', sizes: '48x48', type: 'image/png' }],
    apple: '/brand/apple-touch-icon.png',
  },
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#faf7f2' },
    { media: '(prefers-color-scheme: dark)', color: '#171310' },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    /*
     * en-NG, not en: it sets the right voice for screen readers, the right
     * hyphenation, and tells the browser these prices are Nigerian.
     *
     * The initial palette is system-driven in tokens.css. ThemeToggle applies
     * a stored explicit choice after hydration; the inline bootstrap below
     * applies it before first paint to avoid a flash of the system palette.
     */
    <html lang="en-NG">
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `try { var t = localStorage.getItem('uk-theme'); document.documentElement.dataset.theme = (t === 'light' || t === 'dark') ? t : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch (_) { document.documentElement.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }`,
          }}
        />
        {/*
         * One preload, for the interface face only.
         *
         * Figtree sets every word of body text, so the browser needs it in the
         * first round trip rather than after it has parsed the stylesheet that
         * mentions it. Fraunces is display-only and deliberately left to be
         * discovered: preloading both would put 57 KB in front of the first
         * paint on a connection where that is a quarter of a second.
         *
         * `crossOrigin` is required even same-origin — a font preload without
         * it is fetched in a different mode than the CSS request that follows,
         * and the file is downloaded twice.
         */}
        <link
          rel="preload"
          href="/fonts/figtree-latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        {/*
         * Both providers are client components wrapping an otherwise
         * server-rendered tree. That costs nothing at the boundary — children
         * passed through stay server components — and it is what lets the cart
         * badge in the header and the one in the tap bar agree about a change
         * neither of them made.
         */}
          <ToastProvider>
            <ServiceWorkerRegister />
            <RouteProgress />
            <ScrollChrome />
            <a className="uk-skip-link" href="#main">
              Skip to content
            </a>
            <SetupNotice />
            <SiteHeader />
            <main id="main" className={styles.main}>
              {children}
            </main>
            <MobileTapBar />
            <WhatsAppFloat />
          </ToastProvider>
      </body>
    </html>
  );
}
