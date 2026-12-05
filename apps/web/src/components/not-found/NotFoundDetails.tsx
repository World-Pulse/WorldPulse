'use client'

/**
 * The 404 page's part that reads the address (Nov 29, 2026): the address that isn't a page, the closest one that is
 * (lib/not-found-suggestion.ts) and a search box that starts with the address's words. A client component, since a
 * 404 page gets no address of its own (Next's not-found file convention); nothing is fetched.
 */

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { searchWordsFrom, suggestPage } from '@/lib/not-found-suggestion'

/** Longer addresses are cut, so a bot's long guess doesn't stretch the page */
const SHOWN_MAX = 80

export function NotFoundDetails() {
  const pathname = usePathname() ?? ''
  const suggestion = suggestPage(pathname)
  const words = searchWordsFrom(pathname)
  const shown = pathname.length > SHOWN_MAX ? `${pathname.slice(0, SHOWN_MAX - 1)}…` : pathname || '/'

  return (
    <div className="flex flex-col items-center w-full">
      <p className="text-base sm:text-lg text-wp-text2 leading-relaxed max-w-xl">
        There’s no page at{' '}
        <code className="font-mono text-[0.9em] text-wp-text bg-wp-surface border border-[rgba(255,255,255,0.08)] rounded px-1.5 py-0.5 break-all">{shown}</code>.
        {' '}It may have moved, or the link has a typo.
      </p>
      {suggestion && (
        <p className="mt-3 text-base text-wp-text">
          Did you mean{' '}
          <Link href={suggestion.path} className="text-wp-amber font-semibold underline underline-offset-4 hover:text-wp-text">
            {suggestion.name}
          </Link>
          ?
        </p>
      )}
      <form action="/search" method="get" role="search" className="mt-6 flex gap-2 w-full max-w-md">
        <label htmlFor="not-found-search" className="sr-only">Search WorldPulse</label>
        <input
          id="not-found-search"
          name="q"
          type="search"
          defaultValue={words}
          placeholder="Search stories, places, people"
          className="flex-1 min-w-0 rounded-lg bg-wp-surface border border-[rgba(255,255,255,0.12)] px-4 py-3 text-[15px] text-wp-text placeholder:text-wp-text3 focus:outline-none focus:border-wp-amber"
        />
        <button
          type="submit"
          className="rounded-lg border border-wp-amber/60 px-5 py-3 text-[15px] font-semibold text-wp-amber hover:bg-wp-amber/10 transition-colors"
        >
          Search
        </button>
      </form>
    </div>
  )
}
