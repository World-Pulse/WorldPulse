import { cachedFetch } from '@/lib/server-fetch'
import { OUTLET_KIND_LABELS, type OutletKind } from '@/lib/outlet-kinds'

/**
 * The outlet pages, world-pulse.io/outlets/<website> (Dec 17, 2026; Devon, Dec 16: "Let's go for all 6", item 4):
 * what one news outlet in WorldPulse's directory reports about, from the same count the AI tools' outlet_profile
 * gives (GET /api/v1/public/outlet-reports): its reports of the last OUTLET_DAYS, how many turned verified, its
 * topics, the countries its reports are set in and its newest reports. Only outlets in the directory have a page
 * (about 1,800), so no website someone types makes one.
 */

const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'
/** The public address of the same data, for the head's alternate link */
const PUBLIC_API = 'https://api.world-pulse.io'

/** How many days an outlet page counts (the API counts up to 14) */
export const OUTLET_DAYS = 14

export interface OutletReport {
  id: string
  title: string
  status: string
  topic: string | null
  country: string | null
  at: string | null
  storyId?: string | null
}

export interface OutletPageData {
  site: string
  days: number
  outlet: { site: string; name: string; country: string; kind: string; stateMedia: boolean }
  total: number
  verified: number
  topics: Array<{ topic: string; reports: number }>
  places: Array<{ country: string; reports: number }>
  reports: OutletReport[]
}

/** The website a page address names ("BBC.co.uk", "www.bbc.co.uk" → "bbc.co.uk"); null when it isn't one */
export function outletSiteOf(param: string | null | undefined): string | null {
  let s = String(param ?? '')
  try { s = decodeURIComponent(s) } catch { /* as given */ }
  s = s.trim().toLowerCase().replace(/^www\./, '')
  if (s.length > 100 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(s)) return null
  return s
}

export const outletPath = (site: string): string => `/outlets/${site}`

/** The page's data as JSON at the public API, linked from its head for agents and AI crawlers (Devon's item 5) */
export const outletJsonUrl = (site: string): string =>
  `${PUBLIC_API}/api/v1/public/outlet-reports?site=${encodeURIComponent(site)}&days=${OUTLET_DAYS}`

/** "Politics" for geopolitics, "Other", "Conflict" */
export function topicLabel(topic: string | null | undefined): string {
  if (!topic) return 'Other'
  if (topic === 'geopolitics') return 'Politics'
  return topic.charAt(0).toUpperCase() + topic.slice(1)
}

/** "National", "News agency"; null for a kind the website doesn't name */
export function kindLabel(kind: string | null | undefined): string | null {
  return kind && Object.hasOwn(OUTLET_KIND_LABELS, kind) ? OUTLET_KIND_LABELS[kind as OutletKind] : null
}

/** A whole percentage of the total, 0 when there is none */
export const shareOf = (n: number, total: number): number => (total > 0 ? Math.round((100 * n) / total) : 0)

/** The API's answer as the page uses it, or null when it isn't one (no directory entry: no page) */
export function outletPageData(body: unknown): OutletPageData | null {
  const d = (body && typeof body === 'object' ? (body as { data?: unknown }).data : null) as Partial<OutletPageData> | null | undefined
  if (!d || !d.outlet || typeof d.outlet !== 'object' || typeof d.outlet.name !== 'string' || typeof d.site !== 'string') return null
  const num = (v: unknown) => Number(v) || 0
  return {
    site: d.site,
    days: num(d.days) || OUTLET_DAYS,
    outlet: { site: String(d.outlet.site ?? d.site), name: d.outlet.name, country: String(d.outlet.country ?? ''), kind: String(d.outlet.kind ?? ''), stateMedia: d.outlet.stateMedia === true },
    total: num(d.total),
    verified: num(d.verified),
    topics: (Array.isArray(d.topics) ? d.topics : []).filter(t => t && typeof t.topic === 'string').map(t => ({ topic: t.topic, reports: num(t.reports) })),
    places: (Array.isArray(d.places) ? d.places : []).filter(p => p && /^[A-Z]{2}$/.test(String(p.country))).map(p => ({ country: String(p.country), reports: num(p.reports) })),
    reports: (Array.isArray(d.reports) ? d.reports : []).filter(r => r && typeof r.id === 'string' && typeof r.title === 'string'),
  }
}

/**
 * The outlet's page data; 'missing' when the website isn't in the directory (or isn't a website), 'unavailable' when
 * the API didn't answer. A 503 (a count still being made, or a busy moment) is asked once more after 3 seconds: this
 * process keeps only 2xx and 404 answers (lib/server-fetch.ts), so the second ask goes to the API.
 */
export async function fetchOutletPage(site: string): Promise<OutletPageData | 'missing' | 'unavailable'> {
  const url = `${API_BASE}/api/v1/public/outlet-reports?site=${encodeURIComponent(site)}&days=${OUTLET_DAYS}`
  try {
    let res = await cachedFetch(url, 120_000, 8_000)
    if (res.status === 503) {
      await new Promise(r => setTimeout(r, 3_000))
      res = await cachedFetch(url, 120_000, 8_000)
    }
    if (res.status === 400) return 'missing'
    if (!res.ok) return 'unavailable'
    const body: unknown = await res.json()
    // An API from before Dec 17, 2026 answers without the directory entry at all (the new one says outlet: null for a
    // website outside the directory): not a missing page, so no 404 for a crawler while the API catches up
    const data = body && typeof body === 'object' ? (body as { data?: unknown }).data : null
    if (data && typeof data === 'object' && !Object.hasOwn(data, 'outlet')) return 'unavailable'
    return outletPageData(body) ?? 'missing'
  } catch {
    return 'unavailable'
  }
}

/** The busiest outlets of the last hours that are in the directory, for the outlets index (GET /api/v1/public/busiest-outlets) */
export interface BusyOutlet { site: string; name: string; country: string | null; kind: string | null; stateMedia: boolean; reports: number; verified: number }

export function busyOutletsOf(body: unknown): BusyOutlet[] {
  const d = (body && typeof body === 'object' ? (body as { data?: { outlets?: unknown } }).data : null)
  const list = Array.isArray(d?.outlets) ? d.outlets as Array<Record<string, unknown>> : []
  return list
    .filter(o => o && typeof o.site === 'string' && typeof o.name === 'string' && o.name && outletSiteOf(String(o.site)))
    .map(o => ({
      site: String(o.site), name: String(o.name), country: typeof o.country === 'string' ? o.country : null,
      kind: typeof o.kind === 'string' ? o.kind : null, stateMedia: o.stateMedia === true,
      reports: Number(o.reports) || 0, verified: Number(o.verified) || 0,
    }))
}

export async function fetchBusyOutlets(hours = 72): Promise<BusyOutlet[] | null> {
  try {
    const res = await cachedFetch(`${API_BASE}/api/v1/public/busiest-outlets?hours=${hours}`, 300_000, 8_000)
    if (!res.ok) return null
    return busyOutletsOf(await res.json())
  } catch {
    return null
  }
}
