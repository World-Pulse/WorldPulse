/**
 * The map's under-reported layer (Nov 30, 2026; the map roadmap's "Under-reported layer: countries shaded by how
 * little news their crisis gets"): the countries UNHCR counts at least a million people displaced from, shaded by how
 * many displaced people there are for each news outlet that reported on the country in the last 7 days, the same
 * figures as /under-reported (GET /api/v1/coverage-gap). The brighter, the fewer outlets for the people. A crisis no
 * outlet covered at all is the brightest. A click on a shaded country opens its brief, with its figures.
 *
 * No server code here: the map's page runs in the browser.
 */

import type { GapCrisis } from './coverage-gap'
import { nearTie, tieGap } from './near-tie'
import { people } from './post-text'

/** The crisis figures the layer needs (the API's crises carry more) */
export type UnderCrisis = Pick<GapCrisis, 'rank' | 'code' | 'name' | 'displaced' | 'outlets' | 'peoplePerOutlet'> & {
  stories?: GapCrisis['stories']
}

/**
 * Displaced people per outlet: the breaks between the four shades, and the shades, least under-reported first. One
 * hue, brighter and more opaque as the coverage thins, so the most under-reported stand out on the dark map.
 */
export const UNDER_STOPS = [20_000, 50_000, 100_000] as const
export const UNDER_COLORS = [
  'rgba(217,70,239,0.16)',
  'rgba(217,70,239,0.32)',
  'rgba(232,121,249,0.48)',
  'rgba(245,208,254,0.66)',
] as const

/** The shade of a crisis: by its people per outlet, the brightest when no outlet covered it */
export function underColor(c: Pick<UnderCrisis, 'outlets' | 'peoplePerOutlet'>): string {
  if (!(c.outlets > 0)) return UNDER_COLORS[UNDER_COLORS.length - 1]!
  let i = 0
  while (i < UNDER_STOPS.length && c.peoplePerOutlet >= UNDER_STOPS[i]!) i++
  return UNDER_COLORS[i]!
}

/** The legend's labels, one per shade: "under 20,000", … "100,000 and over" */
export function underLabels(): string[] {
  const f = (n: number) => n.toLocaleString('en-US')
  const s = UNDER_STOPS
  return UNDER_COLORS.map((_, i) => (i === 0 ? `under ${f(s[0])}` : i === s.length ? `${f(s[i - 1]!)} and over` : `${f(s[i - 1]!)} to ${f(s[i]!)}`))
}

/** The API's crises that can be shaded: a two-letter code and real figures each, one per country, in rank order */
export function underCrises(value: unknown): UnderCrisis[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: UnderCrisis[] = []
  for (const c of value as Array<Partial<UnderCrisis> | null>) {
    const code = typeof c?.code === 'string' ? c.code.toUpperCase() : ''
    if (!/^[A-Z]{2}$/.test(code) || seen.has(code)) continue
    if (typeof c?.name !== 'string' || !Number.isFinite(c.displaced) || !Number.isFinite(c.outlets) || !Number.isFinite(c.peoplePerOutlet)) continue
    seen.add(code)
    out.push({
      rank: Number.isFinite(c.rank) ? Number(c.rank) : out.length + 1,
      code, name: c.name, displaced: Number(c.displaced), outlets: Number(c.outlets), peoplePerOutlet: Number(c.peoplePerOutlet),
      ...(Array.isArray(c.stories) ? { stories: c.stories } : {}),
    })
  }
  return out.sort((a, b) => a.rank - b.rank)
}

/** The shading: each crisis's country and its shade */
export function underShading(crises: readonly UnderCrisis[]): Array<{ iso: string; color: string }> {
  return crises.map(c => ({ iso: c.code, color: underColor(c) }))
}

/** The legend's line on the most under-reported: one crisis, or the first two when they are nearly tied */
export function underLead(crises: readonly UnderCrisis[]): string | null {
  const tie = nearTie(crises)
  if (tie) return `Most under-reported: ${tie[0].name} and ${tie[1].name}, nearly tied (${tieGap(tie[0], tie[1])} apart)`
  return crises[0] ? `Most under-reported: ${crises[0].name}` : null
}

export interface UnderBrief {
  /** "Most under-reported", "2nd most under-reported", … */
  place: string
  /** "121,701 displaced people per outlet", or "No outlet reported on it" */
  headline: string
  /** "12.9 million displaced · 106 outlets" */
  figures: string
  /** Nearly tied with the other of the first two */
  tiedWith: string | null
  /** The story most outlets reported on, verified first */
  story: { id: string; title: string; outlets: number; verified: boolean } | null
}

/** "2nd", "11th", "23rd" */
export function ordinal(n: number): string {
  const t = n % 100
  if (t >= 11 && t <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}

/** What the country brief says of a crisis on the list (null: the country isn't one of them) */
export function underBrief(crises: readonly UnderCrisis[], code: string | null): UnderBrief | null {
  const i = code ? crises.findIndex(c => c.code === code.toUpperCase()) : -1
  const c = crises[i]
  if (!c) return null
  const tie = nearTie(crises)
  const tiedWith = tie && (tie[0].code === c.code ? tie[1] : tie[1].code === c.code ? tie[0] : null)
  const stories = (c.stories ?? []).filter(s => s && typeof s.id === 'string' && typeof s.title === 'string')
  const story = stories.find(s => s.verified) ?? stories[0] ?? null
  return {
    place: i === 0 ? 'Most under-reported' : `${ordinal(i + 1)} most under-reported`,
    headline: c.outlets > 0 ? `${c.peoplePerOutlet.toLocaleString('en-US')} displaced people per outlet` : 'No outlet reported on it',
    figures: `${people(c.displaced)} displaced · ${c.outlets.toLocaleString('en-US')} ${c.outlets === 1 ? 'outlet' : 'outlets'}`,
    tiedWith: tiedWith ? tiedWith.name : null,
    story,
  }
}
