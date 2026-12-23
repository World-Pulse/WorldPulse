/**
 * Custom 404 page — renders outside of any locale/next-intl request context.
 * Keeping this simple avoids the "Couldn't find next-intl config file" error
 * that occurs when Next.js tries to statically prerender /_not-found using
 * the root layout's getLocale()/getMessages() calls.
 *
 * Nov 29, 2026 (Devon: "fix the 404 tab title, let's make it more than just a basic page"): "Signal lost", the
 * site's pulse line running flat, the address that isn't a page and the closest one that is, a search box, and the
 * main places to go. Its own tab title (it showed the home page's). Next sends the 404 code and asks search
 * engines not to keep it. Nothing on it is fetched: every bot that guesses addresses gets this page.
 */

import type { Metadata } from 'next'
import Link from 'next/link'
import { NotFoundDetails } from '@/components/not-found/NotFoundDetails'
import { NOT_FOUND_TITLE } from '@/lib/not-found-suggestion'

export const metadata: Metadata = {
  title: NOT_FOUND_TITLE,
  description: 'There’s no page at this address. It may have moved, or the link has a typo.',
}

/** The main places to go, with what each is for */
export const NOT_FOUND_PLACES = [
  { href: '/', name: 'Live feed', what: 'Every verified story as it comes in' },
  { href: '/map', name: 'Live map', what: 'Where the news is happening now' },
  { href: '/briefing', name: 'Daily briefing', what: 'Today’s verified stories in one read' },
  { href: '/week', name: 'This week', what: 'The week’s most-reported stories' },
  { href: '/under-reported', name: 'Under-reported', what: 'The crises few outlets cover' },
  { href: '/check', name: 'Check a link', what: 'Has more than one newsroom reported it?' },
] as const

// The pulse line draws itself, its second beat smaller, then runs flat to a blinking red dot; still for readers
// who turn motion off
const FLATLINE_CSS = `
.nf-line { stroke-dasharray: 1; stroke-dashoffset: 1; animation: nf-draw 2.4s ease-out forwards; }
.nf-dot { opacity: 0; animation: nf-blink 1.2s steps(2, jump-none) 2.4s infinite; }
@keyframes nf-draw { to { stroke-dashoffset: 0; } }
@keyframes nf-blink { 0% { opacity: 1; } 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .nf-line { animation: none; stroke-dashoffset: 0; }
  .nf-dot { animation: none; opacity: 1; }
}
`

function Flatline() {
  return (
    <div className="w-full max-w-sm" aria-hidden="true">
      <style>{FLATLINE_CSS}</style>
      <svg viewBox="0 0 320 64" className="w-full h-auto overflow-visible">
        <defs>
          <linearGradient id="nf-fade" x1="0" y1="0" x2="320" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#f5a623" />
            <stop offset="0.55" stopColor="#f5a623" />
            <stop offset="1" stopColor="#f5a623" stopOpacity="0.2" />
          </linearGradient>
        </defs>
        <path
          className="nf-line"
          pathLength={1}
          d="M4 32 H72 L82 32 L90 8 L100 56 L108 20 L114 32 H152 L159 22 L166 42 L172 32 H294"
          fill="none"
          stroke="url(#nf-fade)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle className="nf-dot" cx="306" cy="32" r="5" fill="#ff3b5c" />
      </svg>
    </div>
  )
}

export default function NotFound() {
  return (
    <div className="min-h-[70vh] flex flex-col items-center px-4 py-12 sm:py-16">
      <div className="w-full max-w-2xl flex flex-col items-center text-center">
        <Flatline />
        <p className="mt-6 font-mono text-[11px] tracking-[3px] uppercase text-wp-amber">Error 404</p>
        <h1 className="mt-2 text-3xl sm:text-4xl font-bold text-wp-text">Signal lost</h1>
        <div className="mt-4 w-full">
          <NotFoundDetails />
        </div>
        <Link
          href="/"
          className="mt-6 px-6 py-3 bg-wp-amber text-black font-semibold rounded-lg hover:bg-wp-amber/90 transition-colors"
        >
          Back to WorldPulse
        </Link>
      </div>

      <nav aria-label="Main places" className="mt-12 w-full max-w-3xl">
        <h2 className="text-center font-mono text-[11px] tracking-[3px] uppercase text-wp-text3 mb-4">Or go to</h2>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {NOT_FOUND_PLACES.map(p => (
            <li key={p.href}>
              <Link
                href={p.href}
                className="block h-full rounded-xl bg-wp-surface border border-[rgba(255,255,255,0.07)] hover:border-wp-amber/60 px-4 py-3 text-left transition-colors"
              >
                <span className="block text-[15px] font-semibold text-wp-text">{p.name}</span>
                <span className="block mt-0.5 text-[13px] text-wp-text3">{p.what}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
