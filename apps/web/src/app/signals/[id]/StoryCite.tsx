'use client'

import Link from 'next/link'
import { useState } from 'react'
import { countPointParts, type CountPoint, type StoryCitation } from '@/lib/story-count'

/** Counts of the history shown on the page, the newest (every count is in the JSON) */
const HISTORY_SHOWN = 12

/**
 * The line to cite a story's WorldPulse Count by, and its count history (Dec 7, 2026; Devon, on putting WorldPulse's
 * mark on what the AI crawlers take: "Why wouldn't we proceed with all of these?"). Under the story's facts, in the
 * page's own HTML so search engines and AI assistants read it too: the count with its name, the time it was counted
 * and the story's page, ready to copy (apps/api/src/lib/story-citation.ts). The count moves as reports come in, so
 * the history under it gives every count the story has had and when: a number quoted earlier can be checked against
 * the time it was quoted. The history is kept 10 minutes; the count now leads it.
 */
export function StoryCite({ citation, history, now }: {
  citation: StoryCitation
  /** Its counts, oldest first (GET /api/v1/stories/:id/count-history) */
  history: CountPoint[]
  /** The count the citation gives */
  now: { outlets: number; countries: number }
}) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    if (!navigator.clipboard) return
    navigator.clipboard.writeText(citation.text)
      .then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) })
      .catch(() => { /* the reader can select the line */ })
  }
  // newest first; the count now first when the kept history hasn't caught up with it
  const newest = history[history.length - 1]
  const behind = !newest || newest.outlets !== now.outlets || newest.countries !== now.countries
  const rows: Array<{ point: CountPoint; now: boolean }> = [
    ...(behind && now.outlets > 0 ? [{ point: { at: citation.asOf, outlets: now.outlets, countries: now.countries }, now: true }] : []),
    ...[...history].reverse().map(point => ({ point, now: false })),
  ].slice(0, HISTORY_SHOWN)
  const earlier = history.length + (rows[0]?.now ? 1 : 0) - rows.length

  return (
    <div className="rounded-lg border border-white/10 px-3 py-2.5" data-story-cite>
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[10px] uppercase tracking-wider text-wp-text3">Cite this count</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center font-mono text-[10px] text-wp-text3 hover:text-wp-amber transition-colors min-h-[32px] px-2 -mr-2"
          aria-label="Copy the line to cite"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="font-mono text-[12px] leading-relaxed text-wp-text2 break-words">{citation.text}</p>
      {rows.length >= 2 ? (
        <details className="mt-1.5">
          <summary className="cursor-pointer font-mono text-[11px] text-wp-text3 hover:text-wp-text2">Count history: every count this story has had</summary>
          <ol className="mt-1.5 space-y-0.5 font-mono text-[11px] text-wp-text3" data-count-history>
            {rows.map(({ point, now: isNow }) => {
              const { when, count } = countPointParts(point)
              return (
                <li key={`${point.at}-${isNow ? 'now' : 'was'}`}>
                  {isNow ? 'As of' : 'From'} <time dateTime={point.at}>{when}</time>: {count}
                </li>
              )
            })}
          </ol>
          <p className="mt-1.5 text-[11px] leading-relaxed text-wp-text3">
            Each count lasts until the next: it covers the two days up to the story&apos;s newest report then.
            {earlier > 0 ? ` ${earlier} earlier ${earlier === 1 ? 'count is' : 'counts are'} in the data. ` : ' '}
            {citation.history && <><a href={citation.history} rel="nofollow" className="text-wp-amber hover:underline">Every count as data</a> · </>}
            <Link href="/how-we-count#worldpulse-count" className="text-wp-amber hover:underline">How the WorldPulse Count works</Link>
          </p>
        </details>
      ) : (
        <p className="mt-1 text-[11px] text-wp-text3">
          <Link href="/how-we-count#worldpulse-count" className="text-wp-amber hover:underline">How the WorldPulse Count works</Link>
        </p>
      )}
    </div>
  )
}
