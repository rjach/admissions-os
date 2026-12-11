import '@fontsource-variable/inter/opsz.css';
import '@fontsource-variable/bricolage-grotesque/opsz.css';
import '@fontsource-variable/caveat';
import '@fontsource-variable/geist-mono';
import './globals.css';
import './home.css';
import './art.css';
import { type Metadata, type Viewport } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { type ReactNode } from 'react';
import { InkDefs } from '@/components/ink';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { websiteEnv } from '@/config/env';
import { SITE_NAME } from '@/content/site';
import { NONCE_HEADER } from '@/lib/nonce-header';
import { THEME_COLORS, THEME_INIT_SCRIPT } from '@/lib/theme';

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(websiteEnv().siteUrl),
    title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
    applicationName: SITE_NAME,
    icons: { icon: { url: '/icon.svg', type: 'image/svg+xml' } },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: THEME_COLORS.light },
    { media: '(prefers-color-scheme: dark)', color: THEME_COLORS.dark },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page is rendered per request so its scripts carry the nonce from src/proxy.ts.
  await connection();
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    // The script in the head may put data-theme on this element before React starts. That is
    // the reader's saved choice, not a mismatch.
    <html lang="en-GB" suppressHydrationWarning>
      <head>
        <script nonce={nonce}>{THEME_INIT_SCRIPT}</script>
      </head>
      <body>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
        <InkDefs />
      </body>
    </html>
  );
}
