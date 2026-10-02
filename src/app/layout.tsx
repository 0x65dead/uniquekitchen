import type { Metadata, Viewport } from 'next';

import { CartProvider } from '@/components/CartProvider';
import { MobileTapBar } from '@/components/MobileTapBar';
import { RouteProgress } from '@/components/RouteProgress';
import { ScrollChrome } from '@/components/ScrollChrome';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';
import { SetupNotice } from '@/components/SetupNotice';
import { SiteFooter } from '@/components/SiteFooter';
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
    'Fitted kitchens and cabinetry, beds, room décor, fabrics and home electronics for Nigerian homes. Prices in naira, delivery quoted by state.',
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
    icon: [{ url: '/brand/favicon-32.png', sizes: '32x32', type: 'image/png' }, { url: '/brand/favicon-48.png', sizes: '48x48', type: 'image/png' }],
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    /*
     * en-NG, not en: it sets the right voice for screen readers, the right
     * hyphenation, and tells the browser these prices are Nigerian.
     *
     * There is no theme-toggle script. Dark mode is driven entirely by
     * `prefers-color-scheme` in tokens.css, which needs no JavaScript, cannot
     * flash the wrong palette before hydration, and keeps every page free of
     * the inline script that would otherwise have to be nonced on each request.
     */
    <html lang="en-NG">
      <head>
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
        <CartProvider>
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
            <SiteFooter />
            <MobileTapBar />
          </ToastProvider>
        </CartProvider>
      </body>
    </html>
  );
}
