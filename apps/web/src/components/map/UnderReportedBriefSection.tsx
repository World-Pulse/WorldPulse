'use client'

/**
 * The under-reported part of the map's country brief (Nov 30, 2026; lib/under-reported-layer.ts): with the
 * under-reported layer on, a crisis country's place on the list, its displaced people per outlet over the last 7 days,
 * the story most outlets reported on, and the list itself. Its links are counted as crisis pages opened from the map
 * (lib/counts.ts, map.crisis; a story's link as a story opened from the map).
 */

import Link from 'next/link'
import { BadgeCheck } from 'lucide-react'
import { underBrief, type UnderCrisis } from '@/lib/under-reported-layer'

const LABEL = 'font-mono text-[9px] tracking-[2px] uppercase text-wp-text3'

export function UnderReportedBriefSection({ crises, code }: { crises: readonly UnderCrisis[]; code: string | null }) {
  const brief = underBrief(crises, code)
  if (!brief || !code) return null
  return (
    <section aria-label="Under-reported crisis" data-under-brief className="rounded-xl border border-[rgba(232,121,249,0.30)] bg-[rgba(217,70,239,0.06)] px-3 py-3 space-y-2">
      <div className={LABEL}>Under-reported · last 7 days</div>
      <div>
        <div className="text-[13px] font-semibold text-wp-text">{brief.place}{brief.tiedWith ? `, nearly tied with ${brief.tiedWith}` : ''}</div>
        <div className="text-[13px] text-[#f0abfc] tabular-nums mt-0.5">{brief.headline}</div>
        <div className="font-mono text-[10px] text-wp-text3 mt-1 tabular-nums">{brief.figures}</div>
      </div>
      {brief.story && (
        <Link href={`/signals/${encodeURIComponent(brief.story.id)}`} className="block rounded-lg bg-white/[0.03] hover:bg-white/[0.06] px-2.5 py-2 transition-colors">
          <span className="block text-[12px] leading-snug text-wp-text line-clamp-2">{brief.story.title}</span>
          <span className="mt-1 flex items-center gap-1 font-mono text-[10px] text-wp-text3">
            {brief.story.verified && <span className="inline-flex items-center gap-0.5 text-wp-green"><BadgeCheck size={11} /> Verified</span>}
            <span>{brief.story.verified ? '· ' : ''}{brief.story.outlets.toLocaleString('en-US')} {brief.story.outlets === 1 ? 'outlet' : 'outlets'}</span>
          </span>
        </Link>
      )}
      <Link href="/under-reported" data-count="map.crisis" className="inline-block text-[12px] text-[#f0abfc] underline underline-offset-2 hover:text-wp-text">
        The under-reported list →
      </Link>
    </section>
  )
}
