/**
 * Where a story ranks in its week (Dec 1, 2026; the map roadmap's Benchmarks): its place among the week's top
 * stories (GET /api/v1/stories/week: the 15 that the most independent outlets reported, each week counting only its
 * own reports), shown on the story's page beside its outlets.
 *
 * Only the week under way and the RANKED_FINISHED_WEEKS finished weeks the API keeps made are looked in: asking the
 * API for an older week has it make that week (about a minute of database work), and story pages are read by search
 * engines all day.
 */

import { finishedWeeks, isoWeekName, weekSpan, weekStart } from './week'

export const RANKED_FINISHED_WEEKS = 4

export interface WeekRank {
  rank: number
  href: string
  /** "No. 3 this week", "No. 5 in the week of Nov 23–29, 2026" */
  label: string
}

/** The parts of a week's page data a rank needs */
export interface RankedWeek {
  week: string
  start: string
  underWay: boolean
  stories: Array<{ id: string; leadId: string }>
}

/**
 * The finished week to look in besides the week under way: the week the story was first reported in, when that is
 * one of the last RANKED_FINISHED_WEEKS finished weeks; else null
 */
export function finishedWeekToRank(at: string | null | undefined, now: Date): string | null {
  const t = at ? Date.parse(at) : NaN
  if (!Number.isFinite(t) || t > now.getTime()) return null
  const name = isoWeekName(new Date(t))
  return finishedWeeks(now, RANKED_FINISHED_WEEKS).some(w => w.name === name) ? name : null
}

/**
 * The story's rank in a week: `keys` are its story id and its report's id (the week lists each story by its story
 * id, or by its report's when no story has claimed it, and by its lead report)
 */
export function rankIn(week: RankedWeek | null | undefined, keys: Array<string | null | undefined>): WeekRank | null {
  if (!week || !Array.isArray(week.stories)) return null
  const wanted = new Set(keys.filter((k): k is string => typeof k === 'string' && k !== ''))
  if (!wanted.size) return null
  const i = week.stories.findIndex(s => wanted.has(s.id) || wanted.has(s.leadId))
  if (i < 0) return null
  const rank = i + 1
  if (week.underWay) return { rank, href: '/week', label: `No. ${rank} this week` }
  const start = weekStart(week.week)
  return start ? { rank, href: `/week/${week.week}`, label: `No. ${rank} in the week of ${weekSpan(start)}` } : null
}

/** `lookup`'s answer when it comes within `ms`, else null: a page waits no longer for a nicety (the lookup goes on) */
export async function within<T>(lookup: Promise<T | null>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms) })
  try {
    return await Promise.race([lookup.catch(() => null), late])
  } finally {
    if (timer) clearTimeout(timer)
  }
}
