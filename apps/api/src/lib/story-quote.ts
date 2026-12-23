/**
 * The sentence a story's page opens with (apps/web/src/lib/story-count.ts, storyFactLine; Dec 7, 2026, Devon: "Make
 * the count quotable"), for the AI tools' answers (routes/mcp.ts: story and check_link): who counted, how many outlets
 * in how many countries, verified or not, and for a story that has run longer than its two-day count, how many since
 * it began. Word for word the page's, so an assistant that quotes either carries WorldPulse's name with the same
 * number: "WorldPulse counted 81 outlets in 36 countries reporting this verified story since Nov 7." The page goes on
 * with the story's figure ("12 killed, according to 13 outlets."), which story_numbers gives.
 * lib/__tests__/story-quote.test.ts checks it against the page's own function.
 */

import { countryLabel } from './outlets'

/** The days a story's count covers, up to its newest report (lib/story-window.ts) */
const STORY_COUNT_DAYS = 2

export interface StoryQuoteFacts {
  /** Whether any of its reports is verified */
  verified: boolean
  /** Websites that reported it in its last two days */
  outlets: number
  /** Websites that have reported it since it began */
  outletsAll?: number | null
  /** How many countries its last two days' outlets are from */
  countries?: number | null
  /** When its first report came in (ISO) */
  firstReportAt?: string | null
  /** Its own country's newsrooms among its last two days' outlets, and that country (two letters) */
  local?: number | null
  country?: string | null
}

/** "Dec 4" (in UTC, as the page says it) */
function storyDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** The page's opening sentence for a story, or '' for one no outlet has reported */
export function storyQuote(f: StoryQuoteFacts): string {
  const n = Math.max(0, Math.floor(Number(f.outlets) || 0))
  if (n <= 0) return ''
  // since it began: never fewer than its last two days
  const all = Math.max(n, Math.floor(Number(f.outletsAll) || 0))
  const day = f.firstReportAt && Number.isFinite(Date.parse(f.firstReportAt)) ? storyDay(f.firstReportAt) : null
  if (all === 1 && !f.verified) return 'WorldPulse counted 1 outlet reporting this story so far: treat it as unconfirmed.'
  const countries = Number(f.countries)
  const where = Number.isInteger(countries) && countries >= 2 ? ` in ${countries} countries` : ''
  const when = all > n ? ` in its last ${STORY_COUNT_DAYS} days` : day ? ` since ${day}` : ' so far'
  const local = Math.floor(Number(f.local) || 0)
  const code = typeof f.country === 'string' && /^[A-Za-z]{2}$/.test(f.country) ? f.country.toUpperCase() : null
  const label = code ? countryLabel(code) : null
  // a code no country name is known for is left out, as the page leaves it (its countryLabel gives null)
  const home = f.verified && local > 0 && local <= n && label && label !== code ? label : null
  const fromHome = home ? `, ${local} of them from ${home}` : ''
  const lead = `WorldPulse counted ${n} outlet${n === 1 ? '' : 's'}${where} reporting this ${f.verified ? 'verified ' : ''}story${when}${fromHome}.`
  const since = all > n ? ` ${all} outlets have reported it since ${day ?? 'it began'}.` : ''
  return f.verified ? `${lead}${since}` : `${lead}${since} It is not verified yet.`
}
