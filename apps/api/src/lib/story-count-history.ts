/**
 * A story's count history (Dec 7, 2026, with the WorldPulse Count's name and citation, lib/story-citation.ts): the
 * WorldPulse Count it had from each moment on, so a number quoted earlier can be checked against when it was quoted.
 * ChatGPT gave 324 outlets for the F-16 story on Dec 7 while its page said 311 by then: both were right, at
 * different times, and nothing on the page showed it.
 *
 * The count covers the two days up to the story's newest report (lib/story-window.ts), so it changes only when a
 * report comes in. At each report's time: the outlets (websites) in the links of the story's reports of the two days
 * up to it, as GET /stories/:id counts them, and how many countries they are from (the outlet directory's, as
 * lib/outlets.ts outletReach counts them). Recounted from the reports WorldPulse holds now, so a report that joined
 * the story later counts from its own time. The last point is the count the story's page gives now.
 *
 * Dec 27, 2026: an article counts from when its own report came in (linkTime). A report that joins a story is given
 * the story's links, and the story's reports are given its link, so the first report carries every later outlet's
 * article: counted from the time of the report it was added to, Sudan's polio story (97752cb8) had 2 outlets from
 * Sudan Tribune's report on Dec 24 at 20:39 UTC, 11 hours before Sudanese Net's own came in. The last point stays the
 * count the page gives: an outlet in the page's two days is in the history's last two days, and the other way round.
 */

import { STORY_COUNT_HOURS } from './story-window'

/** One link of one report: its website, and when WorldPulse took the report in (ms) */
export interface CountLink { host: string; at: number }

/** The count from `at` on, until the next point */
export interface CountPoint { at: string; outlets: number; countries: number }

/**
 * When a link counts from (Dec 27, 2026): the later of its report's time and the time of the story's report whose own
 * article it is (its first link), so an article added to an earlier report counts from when its own report came in.
 * A link that no report of the story has as its own (a copy or a second outlet found for a report) keeps its report's.
 */
export function linkTime(reportAt: number, ownAt: number | null | undefined): number {
  return typeof ownAt === 'number' && Number.isFinite(ownAt) && ownAt > reportAt ? ownAt : reportAt
}

/** Points kept, the newest (a story that ran for weeks changes its count hundreds of times) */
export const MAX_HISTORY_POINTS = 300

/**
 * The points at which a story's count changed, oldest first. `countryOf` gives a website's home country (null when
 * the directory doesn't know it: it counts as an outlet, not as a country).
 */
export function countHistory(
  links: readonly CountLink[],
  countryOf: (host: string) => string | null | undefined,
  windowHours = STORY_COUNT_HOURS,
): CountPoint[] {
  const rows = links
    .filter(l => typeof l.host === 'string' && l.host !== '' && Number.isFinite(l.at))
    .slice()
    .sort((a, b) => a.at - b.at)
  const windowMs = windowHours * 3_600_000
  const country = new Map<string, string | null>()
  const countryOfHost = (host: string): string | null => {
    if (!country.has(host)) country.set(host, countryOf(host) ?? null)
    return country.get(host)!
  }
  // each website in the window with how many of its links are, and each country with how many websites
  const hosts = new Map<string, number>()
  const countries = new Map<string, number>()
  const add = (host: string) => {
    const n = hosts.get(host) ?? 0
    hosts.set(host, n + 1)
    const c = n === 0 ? countryOfHost(host) : null
    if (c) countries.set(c, (countries.get(c) ?? 0) + 1)
  }
  const remove = (host: string) => {
    const n = hosts.get(host) ?? 0
    if (n > 1) { hosts.set(host, n - 1); return }
    hosts.delete(host)
    const c = countryOfHost(host)
    if (!c) return
    const m = (countries.get(c) ?? 0) - 1
    if (m > 0) countries.set(c, m)
    else countries.delete(c)
  }

  const points: CountPoint[] = []
  let left = 0
  let right = 0
  while (right < rows.length) {
    const at = rows[right]!.at
    // every link of this moment, then out with what is older than two days before it (as the API's window:
    // created_at >= newest - 48 hours)
    while (right < rows.length && rows[right]!.at === at) add(rows[right++]!.host)
    while (rows[left]!.at < at - windowMs) remove(rows[left++]!.host)
    const last = points[points.length - 1]
    if (!last || last.outlets !== hosts.size || last.countries !== countries.size) {
      points.push({ at: new Date(at).toISOString(), outlets: hosts.size, countries: countries.size })
    }
  }
  return points.slice(-MAX_HISTORY_POINTS)
}
