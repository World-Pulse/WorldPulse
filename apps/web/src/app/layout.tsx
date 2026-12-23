import type { Metadata, Viewport } from 'next'
import Script from 'next/script'
import { cookies } from 'next/headers'
import { Inter, Bebas_Neue, JetBrains_Mono } from 'next/font/google'
import './globals.css'
import { Providers } from '@/components/providers'
import { TopNav } from '@/components/nav/TopNav'
import { NavProgress } from '@/components/nav/NavProgress'
import { BottomTabBar } from '@/components/nav/BottomTabBar'
import { BreakingAlertBanner } from '@/components/alerts/BreakingAlertBanner'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { CommandPaletteProvider, CommandPalette } from '@/components/CommandPalette'
import { HideOnEmbed } from '@/components/nav/HideOnEmbed'
import { ReaderSeen } from '@/components/ReaderSeen'
import { LocaleProvider } from '@/components/locale/LocaleProvider'
import { LOCALE_COOKIE, localeFromCookie } from '@/lib/locale'
import { X_HANDLE } from '@/lib/share-links'

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  preload: true,
  variable: '--font-sans',
})

const bebasNeue = Bebas_Neue({
  weight: '400',
  subsets: ['latin'],
  display: 'swap',
  preload: true,
  variable: '--font-display',
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'optional',  // non-critical; skip if not cached to avoid layout shift
  preload: false,
  variable: '--font-mono',
})

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: '#06070d',
}

export const metadata: Metadata = {
  // Base for relative metadata URLs (og:image, twitter:image). Without it Next.js
  // falls back to http://localhost:3000. `||` (not `??`) so an empty env value
  // still falls back to the live domain. Same pattern as apps/api alert-email.ts.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://world-pulse.io'),
  // What WorldPulse is, said the way people search (Devon, Oct 20, 2026: it was
  // "Global Intelligence Network", which put it among the dashboards)
  title: 'WorldPulse — How many newsrooms reported each world story',
  // the name, one word, for browsers and apps that read it (Dec 7, 2026: lib/site-name.ts)
  applicationName: 'WorldPulse',
  description: "World news with how many independent outlets reported each story, and which ones. Live map, the week's top stories, open data and a free API.",
  keywords: ['world news', 'breaking news', 'global events', 'open source', 'real-time'],
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'WorldPulse',
  },
  // No og:url here: every page inherits this, and it made each one claim to be
  // the home page in share previews (pages set their own, lib/page-metadata.ts).
  // The share cards (LinkedIn, X, Slack, messages) get a hook instead of the
  // search title (Devon, Oct 29, 2026, on the card in his 500,000-signals post:
  // the old line was "lame", he wanted one that "catches peoples attention");
  // the page title above stays the way people search (Oct 20)
  openGraph: {
    title: 'WorldPulse — Don’t trust one headline. Count the newsrooms.',
    description: "World news with how many independent outlets reported each story, and which ones. Live map, the week's top stories, open data and a free API.",
    type: 'website',
    siteName: 'WorldPulse',
    images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'WorldPulse' }],
  },
  twitter: {
    card: 'summary_large_image',
    site: `@${X_HANDLE}`,
    title: 'WorldPulse — Don’t trust one headline. Count the newsrooms.',
    description: "World news with how many independent outlets reported each story, and which ones. Live map, the week's top stories, open data and a free API.",
    images: ['/og-image.png'],
  },
}

// Prevent /_not-found and other pages from being statically prerendered at build
// time — static prerender runs without a next-intl request context, causing
// NextIntlClientProvider/useTranslations to throw "Couldn't find config file".
export const dynamic = 'force-dynamic'

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The reader's language for the menus, chosen in the language menu (plan L5):
  // read here so the server renders it and nothing flickers. The page itself stays
  // lang="en": its stories are in English (lib/locale.ts)
  const locale = localeFromCookie((await cookies()).get(LOCALE_COOKIE)?.value)
  return (
    <html lang="en" dir="ltr" className="dark" suppressHydrationWarning>{/* (the home page marks a returning reader on this element before it is drawn: lib/welcome.ts) */}
      <Script
        src="https://www.googletagmanager.com/gtag/js?id=G-YJXNFP4046"
        strategy="afterInteractive"
      />
      <Script id="gtag-init" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', 'G-YJXNFP4046');
        `}
      </Script>
      <Script id="sw-register" strategy="afterInteractive">
        {`
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
          }
        `}
      </Script>
      <body className={`${inter.variable} ${bebasNeue.variable} ${jetbrainsMono.variable} ${inter.className} bg-wp-bg text-wp-text antialiased`}>
        {/* Skip to main content for keyboard/screen reader users */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[9999] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-wp-amber focus:text-black focus:font-bold focus:text-[14px] focus:outline-none"
        >
          Skip to main content
        </a>
        <LocaleProvider locale={locale}>
          <Providers>
            {/* CommandPaletteProvider registers the ⌘K/Ctrl+K global shortcut */}
            <CommandPaletteProvider>
              <HideOnEmbed><CommandPalette /></HideOnEmbed>
              {/* a thin bar along the top while the next page loads (Nov 29, 2026) */}
              <HideOnEmbed><NavProgress /></HideOnEmbed>
              <HideOnEmbed><TopNav /></HideOnEmbed>
              {/* under the top menu, news only, each story with its outlet count (Nov 9, 2026: back on) */}
              <BreakingAlertBanner />
              <main
                id="main-content"
                className="pt-[52px] min-h-screen main-content-mobile-pb"
              >
                <ErrorBoundary>{children}</ErrorBoundary>
              </main>
              <HideOnEmbed><BottomTabBar /></HideOnEmbed>
              {/* Tells the reader count a person is here: 8 s in view and a scroll or tap (Nov 16, 2026) */}
              <HideOnEmbed><ReaderSeen /></HideOnEmbed>
            </CommandPaletteProvider>
          </Providers>
        </LocaleProvider>
      </body>
    </html>
  )
}
