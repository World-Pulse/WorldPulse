'use client'

/**
 * The story's timeline (plan items 12c and 12d): every report of this
 * signal's story — signals the scraper's same-story rule linked — from the
 * first, with its outlet, link and time; the moment it turned verified; when a
 * report raised the severity; and the reports new since your last look (kept
 * in this browser). Read from GET /api/v1/stories/:id, which takes any
 * member's signal id. Hidden when the story has only this signal.
 */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { storyTimeline, foldTimeline, clockLabel, sinceFirst, utcClockLabel } from '@/lib/story-timeline'
import { STORY_COUNT_DAYS } from '@/lib/story-count'
import { reachOf, countriesLabel, localLabel, type StoryReach } from '@/lib/story-reach'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

export interface StoryMember {
  id: string
  title: string
  status: string
  outlet: string
  url: string | null
  createdAt: string | null
  verifiedAt: string | null
  severity?: string | null
  position?: number | null
}

export interface StoryDetail {
  storyId: string
  /** Reports in the story; a big story's middle is left out of `signals` */
  size: number
  /** Outlets that reported it in its last two days (lib/story-count.ts; all of them before Oct 20, 2026) */
  outlets?: number
  /** Their websites, A to Z (an outlet whose article was merged into another report included) */
  outletNames?: string[]
  /** Outlets that have reported it since it began, and their websites */
  outletsAll?: number
  outletNamesAll?: string[]
  /** When its first and newest reports came in */
  firstReportAt?: string | null
  latestReportAt?: string | null
  verifiedAt: string | null
  signals: StoryMember[]
  /** The country most of its reports are in; the countries its outlets are from, and its own country's outlets:
   *  of its last two days, and since it began (Nov 8, 2026) */
  country?: string | null
  outletCountries?: number
  localOutlets?: number
  localOutletNames?: string[]
  outletCountriesAll?: number
  localOutletsAll?: number
  localOutletNamesAll?: string[]
  /** The story list's headline for it (Dec 5, 2026) */
  lead?: { id: string; title: string } | null
  /** The headline its one page leads with when pinned by hand, with that report's summary; its latest headline, for
   *  "Latest update" (Dec 12, 2026; lib/story-headline.ts) */
  headline?: { id: string; title: string; summary?: string | null } | null
  latest?: { id: string; title: string } | null
}

/**
 * Where the timeline's outlets are from: the whole life's, as the timeline counts its outlets (the last two
 * days' from an API that sends only those); null from an older API
 */
export function timelineReach(story: StoryDetail): StoryReach | null {
  const all = typeof story.outletCountriesAll === 'number'
  return reachOf(
    story.country,
    all ? story.outletCountriesAll : story.outletCountries,
    all ? story.localOutletsAll : story.localOutlets,
    all ? story.localOutletNamesAll : story.localOutletNames,
  )
}

/**
 * The timeline's outlets: it shows the story's whole life, so every outlet
 * since it began, with the names to check the count against; and how many
 * reported it in its last two days, the story's count elsewhere, when that's
 * fewer ("143 outlets · 48 in its last 2 days"). An older API's answer has
 * only `outlets` and `outletNames`, which were the whole life's.
 */
export function timelineOutlets(story: StoryDetail, shownOutlets: number): { total: number; names: string[]; recent: number | null } {
  const clean = (v: unknown): string[] => (Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string' && n !== '') : [])
  const hasAll = typeof story.outletsAll === 'number'
  const names = clean(hasAll ? story.outletNamesAll ?? story.outletNames : story.outletNames)
  const total = Math.max(shownOutlets, story.outletsAll ?? 0, story.outlets ?? 0, names.length)
  const recent = hasAll && typeof story.outlets === 'number' && story.outlets > 0 && story.outlets < total ? story.outlets : null
  return { total, names, recent }
}

/** The story's other reports, oldest first (the current signal left out) */
export function otherMembers(story: StoryDetail | null, signalId: string): StoryMember[] {
  if (!story || !Array.isArray(story.signals)) return []
  return story.signals.filter(m => m && m.id !== signalId)
}

function timeAgo(d: string | number | null | undefined): string {
  if (d == null) return ''
  const m = Math.floor((Date.now() - new Date(d).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`
}

/** When you last looked at a story (this browser), to mark the reports since */
const SEEN_PREFIX = 'wp_story_seen:'
function readSeen(storyId: string): number | null {
  try {
    const v = Number(localStorage.getItem(SEEN_PREFIX + storyId))
    return Number.isFinite(v) && v > 0 ? v : null
  } catch { return null }
}
function writeSeen(storyId: string): void {
  try { localStorage.setItem(SEEN_PREFIX + storyId, String(Date.now())) } catch { /* private mode */ }
}

/** Reports shown before "Show all" on a long story: the first few and the latest */
const HEAD = 3
const TAIL = 4

const SEVERITY_TEXT: Record<string, string> = { critical: 'text-red-400', high: 'text-orange-400', medium: 'text-amber-300' }

/**
 * `bare`: inside the story page's one "Who reported it" block (plan P2, step
 * 3), under the report's own outlets: no card of its own, "The story so far"
 */
export function StoryMembers({ signalId, bare = false, initial = null }: { signalId: string; bare?: boolean; initial?: StoryDetail | null }) {
  // a verified story's page brings it in its own HTML (Nov 11, 2026), for search engines and AI assistants too
  const [story, setStory] = useState<StoryDetail | null>(initial)
  const [seenAt, setSeenAt] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [showOutlets, setShowOutlets] = useState(false)
  // Times in the reader's own clock once the page runs; in UTC in the page's HTML and the browser's first render,
  // which must match it (Nov 11, 2026: the server's clock isn't the reader's, and React threw the page's HTML away)
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])
  const clock = (at: number) => (mounted ? clockLabel(at) : utcClockLabel(at))

  useEffect(() => {
    if (initial) {
      // The last look first, then this one counts as seen
      setSeenAt(readSeen(initial.storyId))
      writeSeen(initial.storyId)
      return
    }
    let cancelled = false
    fetch(`${API_URL}/api/v1/stories/${encodeURIComponent(signalId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then((body: { success?: boolean; data?: StoryDetail } | null) => {
        if (cancelled || !body?.success || !body.data) return
        // The last look first, then this one counts as seen
        setSeenAt(readSeen(body.data.storyId))
        writeSeen(body.data.storyId)
        setStory(body.data)
      })
      .catch(() => { /* non-fatal: the section stays hidden */ })
    return () => { cancelled = true }
  }, [signalId, initial])

  const others = otherMembers(story, signalId)
  if (!story || others.length === 0) return null

  const { entries, reports, outlets, newCount } = storyTimeline(story.signals, story.verifiedAt, signalId, seenAt)
  const firstAt = entries.find(e => e.kind === 'report')?.at ?? 0
  // The whole story's counts (the API sends the start and the latest of a big one)
  const totalReports = Math.max(reports, story.size || 0)
  // Every outlet that carried it since it began, so the count can be checked against the names
  const { total: totalOutlets, names: outletNames, recent: recentOutlets } = timelineOutlets(story, outlets)
  const outletWord = `${totalOutlets} ${totalOutlets === 1 ? 'outlet' : 'outlets'}`
  // Where they are from: "36 countries", "2 outlets from Poland, where the story is: Defence24, Notes from Poland"
  const reach = timelineReach(story)
  const countries = totalOutlets >= 2 ? countriesLabel(reach) : null
  const local = localLabel(reach)
  // Long stories: the start and the latest, the middle behind "Show all"
  const folds = expanded ? new Map<number, number>() : foldTimeline(entries, HEAD, TAIL)

  return (
    <section className={bare ? 'pt-3 border-t border-white/[0.06] space-y-3' : 'p-4 rounded-xl border border-white/10 bg-white/[0.02] space-y-3'}
      aria-label={bare ? 'The story so far' : 'Story timeline'}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-mono text-[10px] tracking-widest uppercase text-wp-text3">
          {bare ? 'The story so far' : 'Story timeline'} · {totalReports} reports ·{' '}
          {outletNames.length > 0 ? (
            <button type="button" onClick={() => setShowOutlets(v => !v)} aria-expanded={showOutlets}
              className="uppercase tracking-widest underline decoration-dotted underline-offset-2 hover:text-wp-text2 transition-colors">
              {outletWord} {showOutlets ? '▴' : '▾'}
            </button>
          ) : outletWord}
          {countries && ` · ${countries}`}
          {recentOutlets !== null && ` · ${recentOutlets} in its last ${STORY_COUNT_DAYS} days`}
        </span>
        {newCount > 0 && (
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[rgba(245,166,35,0.12)] text-wp-amber">
            {newCount} new since your last look
          </span>
        )}
        {story.verifiedAt && (
          <span className="ml-auto font-mono text-[10px] text-wp-green">✓ Verified {mounted ? timeAgo(story.verifiedAt) : utcClockLabel(new Date(story.verifiedAt).getTime())}</span>
        )}
      </div>

      {local && (
        <p className="text-[12px] text-wp-text2 leading-relaxed">
          <span className="text-wp-amber">{local.long}</span>, where the story is{local.names ? `: ${local.names}` : ''}
          {' · '}
          <Link href="/how-we-count#reach" className="underline decoration-dotted underline-offset-2 hover:text-wp-text">how we count</Link>
        </p>
      )}

      {showOutlets && outletNames.length > 0 && (
        <p className="font-mono text-[11px] leading-relaxed text-wp-text2 break-words" aria-label="Outlets that carried this story">
          {outletNames.join(' · ')}
        </p>
      )}

      <ol className="relative ml-1.5 border-l border-white/10">
        {entries.map((e, i) => {
          if (folds.has(i)) {
            // A folded run of reports starts here, in one line; the rest of the run is skipped
            const count = folds.get(i)!
            if (count === 0) return null
            return (
              <li key={`more-${i}`} className="relative pl-4 py-1.5">
                <span className="absolute -left-[3px] top-[11px] w-[5px] h-[5px] rounded-full bg-white/25" aria-hidden="true" />
                <button type="button" onClick={() => setExpanded(true)}
                  className="font-mono text-[11px] text-wp-text3 hover:text-wp-text2 transition-colors">
                  … {count} more {count === 1 ? 'report' : 'reports'} · show all
                </button>
              </li>
            )
          }
          if (e.kind === 'verified') {
            return (
              <li key={`v-${i}`} className="relative pl-4 py-1.5">
                <span className="absolute -left-[7px] top-[7px] w-[13px] h-[13px] rounded-full bg-wp-green text-[9px] leading-[13px] text-center text-black font-bold" aria-hidden="true">✓</span>
                <span className="text-[12px] text-wp-green">Verified: a second independent outlet reported it</span>
                <span className="ml-2 font-mono text-[10px] text-wp-text3">{clock(e.at)} · {sinceFirst(e.at, firstAt)}</span>
              </li>
            )
          }
          if (e.kind === 'severity') {
            return (
              <li key={`s-${i}`} className="relative pl-4 py-1">
                <span className="absolute -left-[4px] top-[10px] w-[7px] h-[7px] rotate-45 bg-orange-400" aria-hidden="true" />
                <span className={`text-[12px] ${SEVERITY_TEXT[e.severity] ?? 'text-wp-text2'}`}>Severity rose to {e.severity}</span>
              </li>
            )
          }
          const { member: m } = e
          return (
            <li key={m.id} className={`relative pl-4 py-1.5 ${e.current ? 'bg-white/[0.03] rounded-r-lg' : ''}`}>
              <span className={`absolute -left-[5px] top-[11px] w-[9px] h-[9px] rounded-full ${e.first ? 'bg-wp-amber' : m.status === 'verified' ? 'bg-wp-green' : 'bg-white/40'} ${e.current ? 'ring-2 ring-white/60' : ''}`} aria-hidden="true" />
              <div className="flex flex-wrap items-baseline gap-x-2 font-mono text-[10px] text-wp-text3">
                <span>{clock(e.at)}</span>
                {e.first ? <span className="text-wp-amber">First report</span> : <span>{sinceFirst(e.at, firstAt)}</span>}
                {e.isNew && <span className="px-1 rounded bg-[rgba(245,166,35,0.15)] text-wp-amber">NEW</span>}
                {e.current && <span className="text-wp-text2">· you’re reading this</span>}
              </div>
              {e.current ? (
                <span className="block text-[13px] text-wp-text leading-[1.45] line-clamp-2">{m.title}</span>
              ) : (
                <Link href={`/signals/${m.id}`}
                  className="block text-[13px] text-wp-text2 hover:text-wp-text leading-[1.45] line-clamp-2 transition-colors">
                  {m.title}
                </Link>
              )}
              {m.outlet && (
                m.url ? (
                  <a href={m.url} target="_blank" rel="noopener noreferrer"
                    className="font-mono text-[10px] text-wp-text3 hover:text-wp-text2 transition-colors">
                    {m.outlet}{e.newOutlet ? '' : ' (again)'} ↗
                  </a>
                ) : (
                  <span className="font-mono text-[10px] text-wp-text3">{m.outlet}{e.newOutlet ? '' : ' (again)'}</span>
                )
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
