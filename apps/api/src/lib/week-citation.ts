/**
 * WorldPulse Week's line to cite and its finding in words (Dec 13, 2026; Devon, 10:57 AM: "Ok on all of these
 * proceed": item 8, "a finding sentence and cite line on the weekly report page", and item 6, a credit line under
 * the AI tools' week answer). As the coverage gap's (lib/coverage-gap-citation.ts and lib/coverage-gap-finding.ts):
 * made when the week is served, never kept with it, worded as a request, and WorldPulse named with its address in
 * the sentence AI answers quote.
 *
 * The week under way has one address, /week (its dated page redirects there); a finished week is /week/<ISO week>.
 */
import { citationTime, TERMS_URL } from './story-citation'
import { gapDays } from './coverage-gap-citation'
import { WORLDPULSE } from './coverage-gap-finding'

const SITE = (process.env.SITE_URL || 'https://world-pulse.io').replace(/\/+$/, '')
const API = (process.env.API_PUBLIC_URL || 'https://api.world-pulse.io').replace(/\/+$/, '')

export const WEEK_METHOD_URL = `${SITE}/how-we-count`
export const WEEK_CREDIT = 'Please credit WorldPulse and link to this page when you use its counts, as WorldPulse\'s terms ask. The headlines are the outlets\' own.'

/** What of the week the line and the sentence read (GET /api/v1/stories/week's data) */
export interface WeekWindow {
  week?: string | null
  start?: string | null
  end?: string | null
  underWay?: boolean
  generatedAt?: string | null
  /** As GET /api/v1/stories/week lists them: outletCount, the outlets that reported it in the week; countries, theirs */
  stories?: Array<{ title?: string | null; outletCount?: number | null; countries?: number | null }> | null
  compare?: { week?: string | null; samePoint?: boolean; stories?: number | null; before?: number | null } | null
}

export interface WeekCitation {
  source: 'WorldPulse'
  /** "WorldPulse Week 2026-W50 (so far)" */
  title: string
  /**
   * The line to quote as it stands: 'WorldPulse, "WorldPulse Week 2026-W50 (so far)" (Dec 7–13, 2026, as of
   * Dec 13, 2026, 15:00 UTC), https://world-pulse.io/week.'
   */
  text: string
  /** The week's page: /week while it is under way, /week/<ISO week> once it is over */
  url: string
  start: string | null
  /** The end counted to: now for the week under way, the next Monday for a finished one */
  end: string | null
  asOf: string | null
  /** The same figures as data */
  data: string
  method: string
  credit: string
  terms: string
}

const iso = (v: string | null | undefined): string | null => (Number.isFinite(Date.parse(v ?? '')) ? new Date(Date.parse(v!)).toISOString() : null)

/** The days the week's figures cover: Monday to today while it is under way, Monday to Sunday once it is over */
function weekDays(w: WeekWindow): string {
  return gapDays(w.start, w.underWay ? (iso(w.generatedAt) ?? w.end) : w.end)
}

export function weekCitation(w: WeekWindow): WeekCitation {
  const name = w.week ?? ''
  const url = w.underWay ? `${SITE}/week` : `${SITE}/week/${name}`
  const title = `WorldPulse Week ${name}${w.underWay ? ' (so far)' : ''}`
  const asOf = iso(w.generatedAt)
  const days = weekDays(w)
  // the week under way says when it was counted; a finished week is said by its days alone
  const when = [days, w.underWay && asOf ? `as of ${citationTime(asOf)}` : ''].filter(Boolean).join(', ')
  return {
    source: 'WorldPulse',
    title,
    text: `WorldPulse, "${title}"${when ? ` (${when})` : ''}, ${url}.`,
    url,
    start: iso(w.start),
    end: w.underWay ? asOf : iso(w.end),
    asOf,
    data: `${API}/api/v1/stories/week${w.underWay ? '' : `?week=${name}`}`,
    method: WEEK_METHOD_URL,
    credit: WEEK_CREDIT,
    terms: TERMS_URL,
  }
}

const num = (n: number) => Math.round(n).toLocaleString('en-US')

/**
 * The week in two sentences, WorldPulse named with its address: how many verified stories it counted, against the
 * week before (by the same point while the week is under way, as compareSentence says it), and the story the most
 * outlets reported. "WorldPulse (world-pulse.io) counted 59,110 verified stories so far in week 2026-W50 (Dec 7–13,
 * 2026), 55% more than by this point last week (38,156). The most widely reported: “Blasts at Serbian explosives
 * plant kill 11, injure more than 1,700”, by 525 news outlets in 107 countries this week."
 * null when the week has neither a count nor a story.
 */
export function weekFinding(w: WeekWindow): string | null {
  const days = weekDays(w)
  const name = w.week ? `week ${w.week}` : 'the week'
  const span = `${w.underWay ? 'so far in ' : 'in '}${name}${days ? ` (${days})` : ''}`
  const total = typeof w.compare?.stories === 'number' && Number.isFinite(w.compare.stories) ? Math.max(0, Math.round(w.compare.stories)) : null
  const before = typeof w.compare?.before === 'number' && Number.isFinite(w.compare.before) ? w.compare.before : null
  const than = w.compare?.samePoint ? 'by this point last week' : 'the week before'
  let first: string | null = null
  if (total !== null) {
    const counted = `${WORLDPULSE} counted ${num(total)} verified ${total === 1 ? 'story' : 'stories'} ${span}`
    if (before === null || before < 20) first = `${counted}.`
    else {
      const pct = Math.round(((total - before) / before) * 100)
      first = Math.abs(pct) < 3
        ? `${counted}, about the same as ${than} (${num(before)}).`
        : `${counted}, ${Math.abs(pct)}% ${pct > 0 ? 'more' : 'fewer'} than ${than} (${num(before)}).`
    }
  }
  // the week's list is ranked by outlets and seriousness, so its widest story is found by its count, not its place
  const top = (w.stories ?? [])
    .filter(s => typeof s.title === 'string' && s.title.trim() && typeof s.outletCount === 'number' && s.outletCount > 0)
    .reduce<NonNullable<WeekWindow['stories']>[number] | null>((a, s) => (!a || (s.outletCount as number) > (a.outletCount as number) ? s : a), null)
  let second: string | null = null
  if (top) {
    const n = Math.round(top.outletCount as number)
    const where = typeof top.countries === 'number' && top.countries > 1 ? ` in ${num(top.countries)} countries` : ''
    const outlets = `${num(n)} news ${n === 1 ? 'outlet' : 'outlets'}${where} ${w.underWay ? 'this week' : 'that week'}`
    second = first
      ? `The most widely reported: “${top.title!.trim()}”, by ${outlets}.`
      : `The most widely reported story ${WORLDPULSE} counted ${span}: “${top.title!.trim()}”, by ${outlets}.`
  }
  if (!first && !second) return null
  return [first, second].filter(Boolean).join(' ')
}
