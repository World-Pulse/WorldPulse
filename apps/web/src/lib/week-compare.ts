/**
 * Benchmarks (Dec 1, 2026; the map roadmap's "this week against last week"): a week's verified stories against the
 * week before's, in words, for the week's page, its post and its busiest countries. The API counts both weeks over
 * the same span (GET /api/v1/stories/week's compare: while the week is under way, the week before by the same
 * point, counting only what had been verified by then).
 *
 * A change is said only when the week before had at least COMPARE_FROM stories (a handful swings by large
 * percentages), and as "about the same" when it rounds to less than SAME_WITHIN percent.
 */

export const COMPARE_FROM = 20
export const SAME_WITHIN = 3

/** The week against the week before, as GET /api/v1/stories/week gives it */
export interface WeekCompare {
  /** The week before's name ("2026-W48") */
  week: string
  /** True while the week is under way: the week before is counted by the same point */
  samePoint: boolean
  /** Verified stories this week (so far) */
  stories: number
  /** Verified stories the week before (by the same point) */
  before: number
}

export interface Change {
  /** Whole percent, always positive; 0 when about the same */
  pct: number
  dir: 'up' | 'down' | 'same'
}

/** How `now` compares with `before`; null when there is too little to compare */
export function changeOf(now: number, before: number | null | undefined): Change | null {
  if (typeof before !== 'number' || !Number.isFinite(now) || !Number.isFinite(before) || now < 0 || before < COMPARE_FROM) return null
  const pct = Math.round(((now - before) / before) * 100)
  if (Math.abs(pct) < SAME_WITHIN) return { pct: 0, dir: 'same' }
  return { pct: Math.abs(pct), dir: pct > 0 ? 'up' : 'down' }
}

const num = (n: number): string => Math.round(n).toLocaleString('en-US')

/** "by this point last week" while the week is under way, else "the week before" */
const lastWeek = (samePoint: boolean): string => (samePoint ? 'by this point last week' : 'the week before')

/**
 * The week's line: "9,240 verified stories so far this week, 6% more than by this point last week (8,712)." Without
 * enough to compare, the count alone.
 */
export function compareLine(c: WeekCompare): string {
  const n = Math.max(0, Math.round(c.stories))
  const count = `${num(n)} verified ${n === 1 ? 'story' : 'stories'} ${c.samePoint ? 'so far this week' : 'that week'}`
  const ch = changeOf(n, c.before)
  if (!ch) return `${count}.`
  if (ch.dir === 'same') return `${count}, about the same as ${lastWeek(c.samePoint)} (${num(c.before)}).`
  return `${count}, ${ch.pct}% ${ch.dir === 'up' ? 'more' : 'fewer'} than ${lastWeek(c.samePoint)} (${num(c.before)}).`
}

/** A country's change as a mark beside its count ("▲12%", "▼5%"), and the same in words for its title; null: none */
export function countryChange(stories: number, before: number | null | undefined, samePoint: boolean): { mark: string; words: string } | null {
  const ch = changeOf(stories, before)
  if (!ch || typeof before !== 'number') return null
  const words = ch.dir === 'same'
    ? `${num(stories)} verified stories, about the same as ${lastWeek(samePoint)} (${num(before)})`
    : `${num(stories)} verified stories, ${ch.pct}% ${ch.dir === 'up' ? 'more' : 'fewer'} than ${lastWeek(samePoint)} (${num(before)})`
  return { mark: ch.dir === 'same' ? '=' : `${ch.dir === 'up' ? '▲' : '▼'}${ch.pct}%`, words }
}
