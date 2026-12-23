import { cachedFetch } from '@/lib/server-fetch'

/**
 * The situation pages, world-pulse.io/c/<topic>/<country> (Dec 17, 2026; Devon, Dec 16: "Let's go for all 6", item 3):
 * one stable page per topic in one country, e.g. /c/security/NG, "Security in Nigeria", for the four topics the AI
 * bots read the most of against what WorldPulse publishes (security, disasters, conflict and elections). Its stories
 * are the stories list's (GET /api/v1/stories?country=&category=, the last 72 hours, with each story's WorldPulse
 * Count), and its standing among countries comes from GET /api/v1/public/topic-countries (the last 7 days).
 */

const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'
const PUBLIC_API = 'https://api.world-pulse.io'

/** The topics with situation pages, as /c/<slug> names them, and their report category */
export const SITUATION_TOPICS = ['security', 'disaster', 'conflict', 'elections'] as const
export type SituationTopic = (typeof SITUATION_TOPICS)[number]

/** How each reads in a heading: "Disasters in Türkiye" */
export const SITUATION_LABELS: Record<SituationTopic, string> = {
  security: 'Security', disaster: 'Disasters', conflict: 'Conflict', elections: 'Elections',
}

/** The hours of stories a situation page lists (the stories list's most) and the days its standing counts */
export const SITUATION_HOURS = 72
export const STANDING_DAYS = 7
/** Countries listed on a topic page and in the sitemap, per topic */
export const TOP_COUNTRIES = 12

export const isSituationTopic = (slug: string | null | undefined): slug is SituationTopic =>
  typeof slug === 'string' && (SITUATION_TOPICS as readonly string[]).includes(slug)

export const situationPath = (topic: SituationTopic, code: string): string => `/c/${topic}/${code.toUpperCase()}`

/** The page's data as JSON at the public API, linked from its head (Devon's item 5) */
export const situationJsonUrl = (topic: SituationTopic, code: string): string =>
  `${PUBLIC_API}/api/v1/stories?country=${code.toUpperCase()}&category=${topic}&hours=${SITUATION_HOURS}&limit=20`

export interface SituationStory {
  id: string
  leadId: string
  title: string
  outletCount: number
  countries: number
  verifiedAt: string | null
  updatedAt: string | null
  place: string | null
  /** The country most of its reports are in */
  country: string | null
}

export interface TopicCountry { country: string; reports: number; verified: number }

/** The stories list's answer as the page uses it: only stories with a page and a headline */
export function situationStoriesOf(body: unknown): SituationStory[] | null {
  const d = (body && typeof body === 'object' ? (body as { data?: { stories?: unknown } }).data : null)
  if (!d || !Array.isArray(d.stories)) return null
  return (d.stories as Array<Record<string, unknown>>)
    .filter(s => s && typeof s.leadId === 'string' && typeof s.title === 'string' && s.title)
    .map(s => ({
      id: String(s.id ?? s.leadId),
      leadId: String(s.leadId),
      title: String(s.title),
      outletCount: Number(s.outletCount) || 0,
      countries: Number(s.countries) || 0,
      verifiedAt: typeof s.verifiedAt === 'string' ? s.verifiedAt : null,
      updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : null,
      place: typeof s.place === 'string' ? s.place : typeof s.locationName === 'string' ? s.locationName : null,
      country: typeof s.country === 'string' ? s.country.toUpperCase() : null,
    }))
}

/** One topic's countries, most reports first, as GET /api/v1/public/topic-countries gives them */
export function topicCountriesOf(body: unknown): TopicCountry[] | null {
  const d = (body && typeof body === 'object' ? (body as { data?: { countries?: unknown } }).data : null)
  if (!d || !Array.isArray(d.countries)) return null
  return (d.countries as Array<Record<string, unknown>>)
    .filter(c => c && /^[A-Z]{2}$/.test(String(c.country)))
    .map(c => ({ country: String(c.country), reports: Number(c.reports) || 0, verified: Number(c.verified) || 0 }))
}

async function json(url: string, ttlMs: number): Promise<unknown | 'unavailable'> {
  try {
    const res = await cachedFetch(url, ttlMs, 8_000)
    if (!res.ok) return 'unavailable'
    return await res.json()
  } catch {
    return 'unavailable'
  }
}

/**
 * The topic's biggest stories in the country, or 'unavailable'. Only stories set in the country itself: the list for a
 * country also gives stories with some of their reports placed there (asked for NG on Dec 17, 2026, its first story was
 * a burglary in Los Angeles), and a page called "Security in Nigeria" lists Nigeria's.
 */
export async function fetchSituationStories(topic: SituationTopic, code: string): Promise<SituationStory[] | 'unavailable'> {
  const upper = code.toUpperCase()
  const body = await json(`${API_BASE}/api/v1/stories?country=${upper}&category=${topic}&hours=${SITUATION_HOURS}&limit=20`, 120_000)
  if (body === 'unavailable') return 'unavailable'
  const stories = situationStoriesOf(body)
  return stories ? stories.filter(s => s.country === upper) : 'unavailable'
}

/** The topic's countries over the last STANDING_DAYS, or null */
export async function fetchTopicCountries(topic: SituationTopic): Promise<TopicCountry[] | null> {
  const body = await json(`${API_BASE}/api/v1/public/topic-countries?topic=${topic}&days=${STANDING_DAYS}`, 600_000)
  return body === 'unavailable' ? null : topicCountriesOf(body)
}

/** Where a country stands in the topic's countries: its reports and its rank (1 = most), or null when absent */
export function standingOf(countries: TopicCountry[] | null, code: string): { reports: number; rank: number; of: number } | null {
  if (!countries) return null
  const i = countries.findIndex(c => c.country === code.toUpperCase())
  return i < 0 ? null : { reports: countries[i]!.reports, rank: i + 1, of: countries.length }
}
