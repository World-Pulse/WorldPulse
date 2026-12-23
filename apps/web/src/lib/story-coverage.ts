import { countryLabel } from '@/lib/story-reach'

/**
 * Who covered a story where (Dec 17, 2026; Devon, Dec 16: "Let's go for all 6", item 2): from the story's own answer
 * (GET /api/v1/stories/:id, which the page already fetches), who reported it first and when, its outlets of the last
 * two days by the country they are based in, and the languages they wrote in. The AI tools' story_by_country and
 * story_languages give the same; here it is in the story page's own HTML, so crawlers that don't run the page read it.
 */

interface OutletInfo { site: string; name: string | null; country: string | null }
interface Member { outlet?: string | null; createdAt?: string | null }

/** The parts of the story's answer this reads (the API's names) */
export interface CoverageSource {
  country?: string | null
  outletInfo?: OutletInfo[] | null
  languages?: string[] | null
  signals?: Member[] | null
  firstReportAt?: string | null
}

export interface StoryCoverage {
  first: { name: string; country: string | null; at: string } | null
  countries: Array<{ code: string; label: string; own: boolean; outlets: string[] }>
  /** Countries left out of `countries` */
  moreCountries: number
  /** Outlets of the last two days whose home country the directory doesn't know */
  unplaced: number
  languages: string[]
}

/** Countries shown, and outlet names shown per country */
export const COVERAGE_COUNTRIES = 8
export const NAMES_PER_COUNTRY = 4

const languageNames = (() => {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }) } catch { return null }
})()

/** "Spanish" for es; the code itself when the name isn't known */
export function languageName(code: string): string {
  try { return languageNames?.of(code) ?? code } catch { return code }
}

/** The coverage of a story the page fetched, or null when there is too little to say (fewer than two outlets) */
export function storyCoverage(story: CoverageSource | null | undefined): StoryCoverage | null {
  const info = (story?.outletInfo ?? []).filter(o => o && typeof o.site === 'string')
  if (info.length < 2) return null
  const bySite = new Map(info.map(o => [o.site, o]))

  const byCountry = new Map<string, string[]>()
  let unplaced = 0
  for (const o of info) {
    const code = o.country && /^[A-Z]{2}$/.test(o.country) ? o.country : null
    if (!code) { unplaced++; continue }
    const names = byCountry.get(code) ?? []
    const name = o.name || o.site
    if (!names.includes(name)) names.push(name)
    byCountry.set(code, names)
  }
  const own = story?.country ?? null
  const ordered = [...byCountry.entries()]
    .filter(([code]) => countryLabel(code, false))
    .sort((a, b) => Number(b[0] === own) - Number(a[0] === own) || b[1].length - a[1].length || a[0].localeCompare(b[0]))
  const countries = ordered.slice(0, COVERAGE_COUNTRIES).map(([code, outlets]) => ({
    code, label: countryLabel(code, false) ?? code, own: code === own, outlets,
  }))

  // the first report: the story's reports come oldest first (its timeline), the first with an outlet
  const firstMember = (story?.signals ?? []).find(m => m && typeof m.outlet === 'string' && m.outlet && m.createdAt)
  const firstInfo = firstMember?.outlet ? bySite.get(firstMember.outlet) : undefined
  const first = firstMember?.outlet && firstMember.createdAt
    ? { name: firstInfo?.name || firstMember.outlet, country: firstInfo?.country ?? null, at: firstMember.createdAt }
    : null

  const languages = [...new Set((story?.languages ?? []).filter(l => typeof l === 'string' && /^[a-z]{2,3}$/.test(l)))].map(languageName)

  return { first, countries, moreCountries: Math.max(0, ordered.length - countries.length), unplaced, languages }
}

/** "Dec 12, 21:38 UTC" */
export function utcLabel(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
  return `${month} ${d.getUTCDate()}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`
}
