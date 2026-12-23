/**
 * A story's outlet count covers its last two days (Devon, Oct 20, 2026,
 * option 1). A new report joins a story when it matches any of its reports,
 * so a story can run on for days: Oct 20's biggest said 143 outlets and went
 * back to an attack ten days before. So the number shown with a story counts
 * the websites that reported it in the two days up to its newest report, and
 * a story that has run longer also says how many have reported it since it
 * began: "48 outlets in its last 2 days · 143 since Oct 10". The API sets the
 * window (apps/api/src/lib/story-window.ts).
 */

import { countryLabel } from './story-reach'

export const STORY_COUNT_DAYS = 2

export interface StoryOutletCounts {
  /** Websites that reported it in its last two days */
  outlets: number
  /** Websites that have reported it since it began, never fewer */
  outletsAll: number
  /** When its first report came in (ISO), when known */
  firstReportAt: string | null
  /** Whether any of its reports is verified, when the API says */
  verified?: boolean
  /** The story's id (its first report's, or the story id its reports share), when the API says */
  storyId?: string
  /** How many countries its last two days' outlets are from, when the API says (lib/story-reach.ts) */
  countries?: number
  /** The story's one page for search engines (its first verified report with a real headline), when it has one */
  canonicalId?: string
  /** Its WorldPulse Count as a line to cite, with when it was counted (Dec 7, 2026), when the API gives it */
  citation?: StoryCitation
}

/**
 * A story's citation as the API gives it with its count (Dec 7, 2026; apps/api/src/lib/story-citation.ts): the
 * WorldPulse Count to quote, with the time it was counted and the story's page, "WorldPulse Count: 81 outlets in
 * 36 countries (verified), as of Dec 8, 2026, 03:13 UTC. Source: WorldPulse, https://world-pulse.io/signals/<id>",
 * and where every count the story has had is (its count history)
 */
export interface StoryCitation {
  text: string
  url: string
  asOf: string
  history: string | null
}

/** One count a story has had, from `at` on (GET /api/v1/stories/:id/count-history) */
export interface CountPoint { at: string; outlets: number; countries: number }

/** The citation the API gave with a story's count, or undefined when it gave none (or not as expected) */
export function storyCitationOf(v: unknown): StoryCitation | undefined {
  const c = (v ?? {}) as { text?: unknown; url?: unknown; asOf?: unknown; history?: unknown }
  if (typeof c.text !== 'string' || !c.text.startsWith('WorldPulse Count: ')) return undefined
  if (typeof c.url !== 'string' || !/^https:\/\//.test(c.url)) return undefined
  if (typeof c.asOf !== 'string' || !Number.isFinite(Date.parse(c.asOf))) return undefined
  return { text: c.text, url: c.url, asOf: c.asOf, history: typeof c.history === 'string' && /^https:\/\//.test(c.history) ? c.history : null }
}

/** A story's count history as the API gives it: its well-formed points, oldest first */
export function countPointsOf(v: unknown): CountPoint[] {
  const points = (v as { points?: unknown } | null | undefined)?.points
  if (!Array.isArray(points)) return []
  return points.filter((p): p is CountPoint => typeof p?.at === 'string' && Number.isFinite(Date.parse(p.at))
    && Number.isInteger(p.outlets) && p.outlets > 0 && Number.isInteger(p.countries) && p.countries >= 0)
}

/** One count of a story's history in words: when ("Dec 7, 22:40 UTC") and the count ("324 outlets in 53 countries") */
export function countPointParts(p: CountPoint): { when: string; count: string } {
  const d = new Date(p.at)
  const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  const time = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
  return { when: `${day}, ${time} UTC`, count: `${p.outlets} outlet${p.outlets === 1 ? '' : 's'}${p.countries >= 2 ? ` in ${p.countries} countries` : ''}` }
}

/** "Dec 7, 22:40 UTC: 324 outlets in 53 countries" */
export function countPointText(p: CountPoint): string {
  const { when, count } = countPointParts(p)
  return `${when}: ${count}`
}

/** One story's counts from GET /api/v1/stories/outlets, or null when it gives none */
export function storyCountsOf(v: unknown): StoryOutletCounts | null {
  const o = (v ?? {}) as { outlets?: unknown; outletsAll?: unknown; firstReportAt?: unknown; verified?: unknown; storyId?: unknown; countries?: unknown; canonicalId?: unknown; citation?: unknown }
  const outlets = Number(o.outlets)
  if (!Number.isFinite(outlets) || outlets <= 0) return null
  const all = Number(o.outletsAll)
  const first = typeof o.firstReportAt === 'string' && Number.isFinite(Date.parse(o.firstReportAt)) ? o.firstReportAt : null
  return {
    outlets,
    outletsAll: Number.isFinite(all) && all > outlets ? all : outlets,
    firstReportAt: first,
    ...(typeof o.verified === 'boolean' ? { verified: o.verified } : {}),
    ...(typeof o.storyId === 'string' && o.storyId ? { storyId: o.storyId } : {}),
    ...(Number.isInteger(o.countries) && Number(o.countries) >= 2 ? { countries: Number(o.countries) } : {}),
    ...(typeof o.canonicalId === 'string' && UUID.test(o.canonicalId) ? { canonicalId: o.canonicalId } : {}),
    ...(storyCitationOf(o.citation) ? { citation: storyCitationOf(o.citation) } : {}),
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Whether search engines should index a report's page (Nov 8, 2026; Devon: "Do it now" to winning Google, which
 * read 5 to 20 of our pages a day among some 11,000 new ones, most of them one outlet's unconfirmed report): only
 * a verified story's. An unconfirmed report's page stays readable and its links followed, out of search results
 * until its story is verified.
 */
export function storyIndexable(status: string | null | undefined, counts: StoryOutletCounts | null): boolean {
  return status === 'verified' || counts?.verified === true
}

/**
 * The address search engines should read for a report: its story's one page (its first verified report with a
 * real headline, as the sitemap lists it) when the API names it, else its own. A story of 134 reports was 134
 * pages, each its own canonical.
 */
export function storyCanonicalPath(signalId: string, counts: StoryOutletCounts | null): string {
  return `/signals/${counts?.canonicalId ?? signalId}`
}

/**
 * What else a verified story's fact line says (Nov 11, 2026, G29: "the story's figures and its own country's
 * newsrooms in that sentence"): how many of its last two days' outlets are newsrooms of the story's own country,
 * and its figure (topFigure)
 */
export interface StoryFactExtras {
  /** Its own country's outlets among them, and that country (two letters) */
  local?: number
  country?: string | null
  /** "12 killed", and how many of those outlets give it (topFigure) */
  figure?: { text: string; outlets: number } | null
}

/**
 * The story's facts, first on its page and in its search-result description, so readers, search engines and AI
 * assistants that quote the page get them before anything else (Nov 8, 2026). Its first sentence names who counted
 * (Dec 7, 2026, Devon: "Make the count quotable"), so a quote of it carries WorldPulse's name with the number:
 * "WorldPulse counted 81 outlets in 36 countries reporting this verified story since Nov 7."
 * The count is the story's last two days (above). A story that has run longer says so, then how many since it
 * began: the line used to say "191 outlets ... since Dec 4" of a story 276 had reported since Dec 4 (Reko Diq, Dec 7).
 * A verified story's own country's newsrooms and its figure follow (Nov 11): "..., 2 of them from Bulgaria.
 * 12 killed, according to 13 outlets."
 */
export function storyFactLine(f: { verified: boolean; outlets: number; outletsAll?: number; countries?: number; firstReportAt?: string | null } & StoryFactExtras): string {
  const n = Math.max(0, Math.floor(f.outlets))
  if (n <= 0) return ''
  // since it began: never fewer than its last two days
  const all = Math.max(n, Math.floor(Number(f.outletsAll) || 0))
  const day = f.firstReportAt && Number.isFinite(Date.parse(f.firstReportAt)) ? storyDay(f.firstReportAt) : null
  if (all === 1 && !f.verified) return 'WorldPulse counted 1 outlet reporting this story so far: treat it as unconfirmed.'
  const where = f.countries && f.countries >= 2 ? ` in ${f.countries} countries` : ''
  const when = all > n ? ` in its last ${STORY_COUNT_DAYS} days` : day ? ` since ${day}` : ' so far'
  const local = Math.floor(Number(f.local) || 0)
  const home = f.verified && local > 0 && local <= n ? countryLabel(f.country) : null
  const fromHome = home ? `, ${local} of them from ${home}` : ''
  const lead = `WorldPulse counted ${n} outlet${n === 1 ? '' : 's'}${where} reporting this ${f.verified ? 'verified ' : ''}story${when}${fromHome}.`
  const since = all > n ? ` ${all} outlets have reported it since ${day ?? 'it began'}.` : ''
  if (!f.verified) return `${lead}${since} It is not verified yet.`
  const text = f.figure?.text?.trim() ?? ''
  const figure = f.figure && f.figure.outlets >= 2 && f.figure.outlets <= n && text
    ? ` ${text.charAt(0).toUpperCase()}${text.slice(1)}, according to ${f.figure.outlets} outlets.`
    : ''
  return `${lead}${since}${figure}`
}

/** A story's figures as GET /api/v1/stories/:id/figures gives them (the page's StoryFigures) */
interface FiguresLike {
  figures?: Array<{ label?: unknown; values?: Array<{ text?: unknown; outlets?: unknown; lastAt?: unknown }> }>
}

/**
 * A story's figure for its fact line, of its first kind (killed, then injured, missing...: the API's order): the
 * newest of the figures two or more outlets give, and at least half as many as give the most-reported one. A toll
 * that rose is said as it stands: of Bulgaria's pile-ups on Nov 11, "12 killed" from 13 outlets, not the earlier
 * "11" from 16. Null when no figure has two outlets.
 */
export function topFigure(data: FiguresLike | null | undefined): { text: string; outlets: number } | null {
  const first = Array.isArray(data?.figures) ? data.figures.find(f => Array.isArray(f?.values) && f.values.length > 0) : undefined
  if (!first || typeof first.label !== 'string' || !first.label) return null
  const at = (v: { lastAt?: unknown }) => (typeof v.lastAt === 'string' ? Date.parse(v.lastAt) || 0 : 0)
  const values = (first.values ?? []).filter(v => typeof v?.text === 'string' && v.text.trim() !== '' && Number(v.outlets) > 0)
  const most = Math.max(0, ...values.map(v => Number(v.outlets)))
  const best = values
    .filter(v => Number(v.outlets) >= 2 && 2 * Number(v.outlets) >= most)
    .sort((a, b) => at(b) - at(a) || Number(b.outlets) - Number(a.outlets))[0]
  return best ? { text: `${String(best.text).trim()} ${first.label.toLowerCase()}`, outlets: Math.floor(Number(best.outlets)) } : null
}

/** "Oct 10" (in UTC, so the server's page and the browser's agree) */
export function storyDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** "143 since Oct 10" when more have reported it since it began, else '' */
export function sinceText(outlets: number, outletsAll: number, firstReportAt: string | null | undefined): string {
  if (!(outletsAll > outlets)) return ''
  const day = firstReportAt && Number.isFinite(Date.parse(firstReportAt)) ? storyDay(firstReportAt) : null
  return `${outletsAll} since ${day ?? 'it began'}`
}

/**
 * The story page's browser-tab and search-result title (plan N8): the
 * headline, then "verified by N outlets" when the story is verified and two or
 * more outlets carried it in its last two days: the same count the page shows
 * as "Verified · N outlets", and "in M countries" from two on, as the badge
 * says "Verified · 81 outlets · 36 countries" (Nov 8, 2026, plan G25). Without counts, or when it isn't verified, the
 * headline alone (nothing is claimed that the page doesn't show).
 */
export function storyPageTitle(headline: string, counts: StoryOutletCounts | null): string {
  if (!counts || counts.verified !== true || counts.outlets < 2) return headline
  const where = counts.countries && counts.countries >= 2 ? ` in ${counts.countries} countries` : ''
  return `${headline} · verified by ${counts.outlets} outlets${where}`
}
