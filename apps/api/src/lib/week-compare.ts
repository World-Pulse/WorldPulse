/**
 * Benchmarks (Dec 1, 2026; the map roadmap's "this week against last week"): a week's verified stories against the
 * week before, in all and for each of its busiest countries, so the week's page and its post can say "up 6% on last
 * week" at a glance.
 *
 * The week under way is set against the week before AT THE SAME POINT: from its Monday to the same hour of its
 * Sunday-to-be, counting only what was verified by then. Reports wait for their second outlet before they are
 * verified, so the week before, counted now, would otherwise include hours of reports that this week's newest have
 * not had time to reach, and every week would look quieter than the last until it ended. A finished week is set
 * against the whole week before.
 *
 * One more query per digest (GET /stories/week, made off the request path every 15 minutes at most), over the week
 * before's window only.
 */

const DAY_MS = 86_400_000

/** The week before's window to set against [start, until): the same span, 7 days earlier */
export function beforeWindow(start: Date, until: Date): { lo: Date; hi: Date } {
  return { lo: new Date(start.getTime() - 7 * DAY_MS), hi: new Date(until.getTime() - 7 * DAY_MS) }
}

/**
 * A window's verified stories, by country and in all (GROUPING SETS: one row per country code, and one row, whole = 1,
 * for every verified story of the window, placed or not). Bindings: from, to and, when `byThen`, the moment a
 * report must have been verified by (the same point of the week before).
 */
export function weekCountsSql(storyKey: string, byThen: boolean): string {
  return `SELECT country_code AS code, GROUPING(country_code)::int AS whole, count(DISTINCT ${storyKey})::int AS stories
            FROM signals
           WHERE status = 'verified' AND created_at >= ? AND created_at < ?${byThen ? ' AND COALESCE(verified_at, created_at) < ?' : ''}
           GROUP BY GROUPING SETS ((country_code), ())`
}

export interface WeekCounts {
  /** Every verified story of the window (null: the database gave no total row) */
  total: number | null
  /** Verified stories by two-letter country code */
  byCountry: Map<string, number>
}

/** The rows of weekCountsSql as a total and counts by country (codes that aren't two capital letters are left out) */
export function parseWeekCounts(result: unknown): WeekCounts {
  const rows = (result as { rows?: Array<Record<string, unknown>> } | null | undefined)?.rows ?? []
  let total: number | null = null
  const byCountry = new Map<string, number>()
  for (const r of rows) {
    const n = Number(r.stories)
    if (!Number.isFinite(n) || n < 0) continue
    if (Number(r.whole) === 1) { total = Math.floor(n); continue }
    const code = typeof r.code === 'string' ? r.code.trim() : ''
    if (/^[A-Z]{2}$/.test(code)) byCountry.set(code, Math.floor(n))
  }
  return { total, byCountry }
}

/** A country code's place in the busiest list: most stories first, then by code so the order never flickers */
export function busiest(byCountry: Map<string, number>): Array<[string, number]> {
  return [...byCountry].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

/** The week against the week before, as the digest gives it (GET /stories/week's compare) */
export interface WeekCompareCounts { week: string; samePoint: boolean; stories: number; before: number }

/**
 * In words, as the website's week page says it (apps/web/src/lib/week-compare.ts: a change only on 20 stories or
 * more the week before, "about the same" under 3%): "9,240 verified stories so far this week, 6% more than by this
 * point last week (8,712)."
 */
export function compareSentence(c: WeekCompareCounts): string {
  const num = (n: number) => Math.round(n).toLocaleString('en-US')
  const n = Math.max(0, Math.round(c.stories))
  const count = `${num(n)} verified ${n === 1 ? 'story' : 'stories'} ${c.samePoint ? 'so far this week' : 'that week'}`
  if (!Number.isFinite(c.before) || c.before < 20) return `${count}.`
  const pct = Math.round(((n - c.before) / c.before) * 100)
  const than = c.samePoint ? 'by this point last week' : 'the week before'
  if (Math.abs(pct) < 3) return `${count}, about the same as ${than} (${num(c.before)}).`
  return `${count}, ${Math.abs(pct)}% ${pct > 0 ? 'more' : 'fewer'} than ${than} (${num(c.before)}).`
}
