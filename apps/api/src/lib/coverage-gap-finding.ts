/**
 * The coverage gap's finding in words (Dec 13, 2026; Devon, Dec 12, 11:39 PM: "1,3,4,5,2 go", item 4: WorldPulse
 * named in the sentence AI quotes). Outside tests that day found AI search answers taking the report's figures right
 * but saying the comparison themselves: ChatGPT Search named WorldPulse for Week 48 yet "reversed the comparison in its
 * opening before getting it right at the end" (Sudan and South Sudan were 0.9% apart that week), and another assistant
 * worked out "43% more displaced people than Ukraine, 89% fewer outlets" on its own. Duck.ai had credited WorldPulse
 * by name on a story page whose first line and description were the count in a sentence that names WorldPulse. So the
 * report says its finding the same way: WorldPulse named, the least covered crisis for the number of people
 * displaced, its outlets and people per outlet, UNHCR's figures credited to UNHCR, and the best covered for
 * comparison. The page leads with it and gives it as its description, the API and the AI tool give it as they are.
 * WorldPulse is named with its address (Gemini, asked the same evening why it hadn't used the site, said a search for
 * "worldpulse" found worldpulse.org, another organisation): a quote of the sentence carries the site it came from.
 */

/** How the finding names WorldPulse: with its address, so a quote leads to the right site */
export const WORLDPULSE = 'WorldPulse (world-pulse.io)'
import { gapDays } from './coverage-gap-citation'
import type { CoverageGap, GapCrisis } from './coverage-gap'

/**
 * How close (relative to the larger) the first two crises' people per outlet are to count as nearly tied: the same
 * rule as the page's (apps/web/src/lib/near-tie.ts), so the finding names both when the page does
 */
export const NEAR_TIE = 0.05

type Crisis = Pick<GapCrisis, 'name' | 'displaced' | 'outlets' | 'peoplePerOutlet'>

/** The first two crises when they are nearly tied, else null; a crisis no outlet covered is first on its own */
export function nearTie<T extends Crisis>(crises: readonly T[]): [T, T] | null {
  const [a, b] = crises
  if (!a || !b || a.outlets <= 0 || b.outlets <= 0) return null
  const hi = Math.max(a.peoplePerOutlet, b.peoplePerOutlet)
  if (!(hi > 0)) return null
  return Math.abs(a.peoplePerOutlet - b.peoplePerOutlet) / hi < NEAR_TIE ? [a, b] : null
}

/** "0.9%": how far apart two nearly tied crises are (the page's tieGap) */
function apart(a: Crisis, b: Crisis): string {
  const hi = Math.max(a.peoplePerOutlet, b.peoplePerOutlet)
  const pct = hi > 0 ? (Math.abs(a.peoplePerOutlet - b.peoplePerOutlet) / hi) * 100 : 0
  return pct < 0.1 ? 'under 0.1%' : `${pct.toFixed(1)}%`
}

const n = (x: number) => Math.round(x).toLocaleString('en-US')
/** "12.9 million", "980,000" (the page's people()) */
const people = (x: number) => (x >= 1_000_000 ? `${(x / 1_000_000).toFixed(1)} million` : n(x))
const outlets = (x: number) => `${n(x)} news outlet${x === 1 ? '' : 's'}`

/**
 * The finding, two sentences, or null when there is nothing to compare (no crises, or no outlet reported on any).
 * E.g. 'WorldPulse (world-pulse.io) counted 125 news outlets reporting on Sudan in the last 7 days (Dec 6–13, 2026), one for every
 * 103,203 of its 12.9 million displaced people (UNHCR's 2025 figures). Of the 18 countries where at least a million
 * people are displaced, Sudan got the least coverage for the number of people displaced; Ukraine got the most, one
 * outlet for every 8,193 of its 9.0 million.'
 */
export function coverageGapFinding(g: Pick<CoverageGap, 'window' | 'week' | 'start' | 'end' | 'crises'> & Partial<Pick<CoverageGap, 'unhcrYear'>>): string | null {
  const crises = g.crises ?? []
  if (!crises.length || !crises.some(c => c.outlets > 0)) return null
  const days = gapDays(g.start, g.end)
  const when = g.window === 'week'
    ? (days ? `in the week of ${days}` : g.week ? `in week ${g.week}` : 'that week')
    : (days ? `in the last 7 days (${days})` : 'in the last 7 days')
  const unhcr = typeof g.unhcrYear === 'number' && Number.isFinite(g.unhcrYear) ? `UNHCR's ${g.unhcrYear} figures` : 'UNHCR'
  const tie = nearTie(crises)
  const [a] = crises
  const lead: Crisis[] = tie ?? [a!]

  let first: string
  if (tie) {
    const [x, y] = tie
    first = `${WORLDPULSE} counted ${outlets(x.outlets)} reporting on ${x.name} and ${n(y.outlets)} on ${y.name} ${when}: `
      + `one for every ${n(x.peoplePerOutlet)} of ${x.name}'s ${people(x.displaced)} displaced people, `
      + `and one for every ${n(y.peoplePerOutlet)} of ${y.name}'s ${people(y.displaced)} (${unhcr}).`
  } else if (a!.outlets > 0) {
    first = `${WORLDPULSE} counted ${outlets(a!.outlets)} reporting on ${a!.name} ${when}, `
      + `one for every ${n(a!.peoplePerOutlet)} of its ${people(a!.displaced)} displaced people (${unhcr}).`
  } else {
    first = `${WORLDPULSE} counted no news outlets reporting on ${a!.name} ${when}, though ${people(a!.displaced)} of its people are displaced (${unhcr}).`
  }
  if (crises.length < 2) return first

  const least = tie
    ? `${tie[0].name} and ${tie[1].name} got the least coverage for the number of people displaced, nearly tied (${apart(tie[0], tie[1])} apart)`
    : `${a!.name} got the least coverage for the number of people displaced`
  // the best covered for the number displaced: the last in the ranking, when it isn't one already named
  const z = crises[crises.length - 1]!
  const most = !lead.includes(z) && z.outlets > 0
    ? `; ${z.name} got the most, one outlet for every ${n(z.peoplePerOutlet)} of its ${people(z.displaced)}`
    : ''
  return `${first} Of the ${crises.length} countries where at least a million people are displaced, ${least}${most}.`
}
