/**
 * The words to post with a page's share picture (Nov 29, 2026, the map roadmap's first upgrade: "Copy post text next
 * to every share picture"). Every page with a share picture of its own offers its post: the picture's own names and
 * figures, written out as a post, and the page's address. Each post is built from the same data its picture is drawn
 * from (the same API answer, which the website keeps 2 minutes), so the words and the picture can't disagree, as the
 * Sudan and South Sudan post did. Plain words; WorldPulse one word; the countries covered are always 202
 * (lib/coverage-count.ts). Nothing here is server-only: the story, country and map pages build their posts in the
 * browser (lib/__tests__/post-text.test.ts checks each post's figures against its picture's).
 */

import { COUNTRIES_COVERED } from './coverage-count'
import { weekSpan } from './week'
import { nearTie, tieGap } from './near-tie'
import { drawable } from './drawable'
import { compareLine, type WeekCompare } from './week-compare'

/** A post: its words, then the page's address on a line of its own */
export interface Post {
  body: string
  link: string
  /** At most 230 characters, for X and Bluesky, when the body is longer */
  short?: string
  /** When figures that change were made (a list still under way), so the share menu can say how old they are */
  asOf?: string
}

/** Figures older than this make no ready post (Nov 29, 2026): the picture shown with the link may have moved on */
export const POST_FRESH_HOURS = 6

/**
 * A page open longer than this makes no ready post for figures that change (Nov 29, 2026): the share menu's picture
 * is drawn when the menu opens, so it may already show newer figures than the words the page loaded with.
 */
export const PAGE_FRESH_MINUTES = 30

/** How old a post's figures are, and why there is no ready post: its figures are too old, or the page has been open too long */
export interface PostAge {
  label: string
  stale: false | 'figures' | 'page'
}

/**
 * How old a post's figures are ("Figures from 3 hours ago") as of `now`, and whether to hold the post; null for a post
 * whose figures don't change. `loadedAt` is when the page got its figures.
 */
export function postFreshness(asOf: string | undefined, now: number, loadedAt = now): PostAge | null {
  const t = Date.parse(asOf ?? '')
  if (!Number.isFinite(t)) return null
  const mins = Math.max(0, Math.round((now - t) / 60_000))
  const hours = Math.round(mins / 60)
  const label = mins < 2 ? 'Figures from just now'
    : mins < 60 ? `Figures from ${mins} minutes ago`
    : `Figures from ${hours} hour${hours === 1 ? '' : 's'} ago`
  const stale = mins > POST_FRESH_HOURS * 60 ? 'figures' : now - loadedAt > PAGE_FRESH_MINUTES * 60_000 ? 'page' : false
  return { label, stale }
}

/** The most characters a post's short words may have: X counts its link and "via @WorldPulse_io" too */
export const SHORT_MAX = 230

/**
 * The file name a saved share picture gets (Nov 29, 2026, "Save picture"): the site, the page and the day on the
 * saver's own calendar, "worldpulse-under-reported-2026-11-29.png"
 */
export function pictureName(path: string, now: Date): string {
  const page = path.split('/').filter(Boolean).join('-').replace(/[^A-Za-z0-9-]/g, '').slice(0, 80)
  const two = (n: number) => String(n).padStart(2, '0')
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
  return `worldpulse${page ? `-${page}` : ''}-${day}.png`
}

/** The post as it is copied: the words, a blank line, the address */
export const postText = (p: Post): string => `${p.body}\n\n${p.link}`

/** The page's address in a post: world-pulse.io/under-reported/2026-W48 (no https: X and Bluesky link it as it is) */
export const postLink = (path: string): string => `world-pulse.io${path === '/' ? '' : path}`

const num = (n: number): string => Math.round(n).toLocaleString('en-US')
const plural = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n === 1 ? one : many}`
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim()
const paragraphs = (...parts: Array<string | null | false | undefined>): string => parts.filter(Boolean).join('\n\n')
/** At most SHORT_MAX characters, cut at a word */
const fit = (text: string): string => (text.length <= SHORT_MAX ? text : `${text.slice(0, SHORT_MAX - 1).replace(/\s+\S*$/, '')}…`)

// the countries a sentence names with "the": "reported on the United States"
const WITH_THE = /^(United .+|Central African Republic|Czech Republic|Dominican Republic|Democratic Republic of the Congo|Republic of the Congo|Netherlands|Philippines|Bahamas|Gambia|Maldives|Comoros|Seychelles|Marshall Islands|Solomon Islands|Vatican City)$/

/** "the United States", "China": a country's name inside a sentence */
export const inSentence = (name: string): string => (WITH_THE.test(name) ? `the ${name}` : name)

/** "12.9 million", "980,000": as the under-reported list says it (lib/coverage-gap.ts) */
export function people(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} million`
  return Math.round(n).toLocaleString('en-US')
}

/**
 * The under-reported crises (picture: lib/coverage-gap.ts, gapCardText); `span` = gapSpan(d). With the year of the
 * displacement figures (they are yearly), the most-covered country for comparison, and when the first two are nearly
 * tied both of them (lib/near-tie.ts), as the picture names both (Nov 29, 2026).
 */
export function gapPost(
  d: {
    window: 'last7days' | 'week'
    crises: Array<{ name: string; displaced: number; outlets: number; peoplePerOutlet: number }>
    mostCovered?: Array<{ name: string; outlets: number }>
    unhcrYear?: number
    generatedAt?: string
  },
  span: string,
  path: string,
): Post {
  const week = d.window === 'week'
  const when = week ? `in the week of ${span}` : 'this week'
  const during = week ? 'that week' : 'in the last 7 days'
  // a finished week's figures don't change; the last 7 days' do
  const asOf = week ? undefined : d.generatedAt
  const link = postLink(path)
  const first = d.crises[0]
  if (!first) {
    return { body: `The world's under-reported crises ${when}: the countries where at least a million people are displaced, ranked by how few news outlets reported on them.`, link, asOf }
  }
  const figures = d.unhcrYear ? ` (${d.unhcrYear} figures)` : ''
  const tie = nearTie(d.crises)
  const lead = tie ?? [first]
  const then = d.crises.slice(lead.length, lead.length + 3).map(c => c.name)
  const top = d.mostCovered?.find(c => !lead.some(l => l.name === c.name))
  const compare = top && top.outlets > Math.max(...lead.map(c => c.outlets))
    ? `For comparison, ${plural(top.outlets, 'outlet')} reported on ${inSentence(top.name)} ${during}.`
    : null
  if (tie) {
    const [a, b] = tie
    return {
      body: paragraphs(
        `The most under-reported crisis ${when} is a near tie: ${a.name} and ${b.name}.`,
        `${a.name}: ${people(a.displaced)} people displaced${figures}, and ${plural(a.outlets, 'news outlet')} reported on it ${during}.\n${b.name}: ${people(b.displaced)} displaced, and ${plural(b.outlets, 'outlet')}.`,
        `That is ${num(a.peoplePerOutlet)} and ${num(b.peoplePerOutlet)} displaced people for every outlet that covered them, ${tieGap(a, b)} apart.`,
        compare,
        then.length ? `Then ${then.join(', ')}.` : null,
      ),
      short: fit(`The most under-reported crisis ${when} is a near tie: ${a.name} (${people(a.displaced)} displaced, ${plural(a.outlets, 'outlet')}) and ${b.name} (${people(b.displaced)}, ${plural(b.outlets, 'outlet')}).`),
      link,
      asOf,
    }
  }
  const covered = first.outlets === 0
    ? `No news outlet WorldPulse reads reported on it ${during}.`
    : `${plural(first.outlets, 'news outlet')} reported on it ${during}.`
  return {
    body: paragraphs(
      `The most under-reported crisis ${when}: ${first.name}.`,
      `${people(first.displaced)} people displaced${figures}. ${covered}${compare ? ` ${compare}` : ''}`,
      then.length ? `Then ${then.join(', ')}.` : null,
    ),
    short: fit(`The most under-reported crisis ${when}: ${first.name}. ${people(first.displaced)} people displaced; ${covered.charAt(0).toLowerCase()}${covered.slice(1)}`),
    link,
    asOf,
  }
}

/** WorldPulse Week (picture: lib/week-card.ts, weekCardText) */
export function weekPost(
  d: { start: string; underWay: boolean; generatedAt?: string; stories: Array<{ title: string; outletCount: number; verifiedAt?: string | null }>; compare?: WeekCompare | null },
  path: string,
): Post {
  const span = weekSpan(new Date(d.start))
  const n = d.stories.length
  // No. 1, when its picture can draw the headline (lib/drawable.ts, as lib/week-card.ts)
  const lead = d.stories[0] && drawable(d.stories[0].title) ? d.stories[0] : undefined
  // the week under way changes; a finished week doesn't
  const asOf = d.underWay ? d.generatedAt : undefined
  if (!n) {
    return { body: `WorldPulse Week, ${span}: no story two outlets reported${d.underWay ? ' yet' : ''}.`, link: postLink(path), asOf }
  }
  const proof = lead ? (lead.verifiedAt ? `verified, ${plural(lead.outletCount, 'outlet')}` : plural(lead.outletCount, 'outlet')) : null
  return {
    body: paragraphs(
      `WorldPulse Week, ${span}${d.underWay ? ', so far' : ''}: the ${n === 1 ? 'top story' : `top ${n} stories`}, ranked by how many independent outlets reported each.`,
      proof && lead ? `No. 1: ${flat(lead.title)} (${proof})` : null,
      // against the week before, from the same answer as the rest (Dec 1, 2026: Benchmarks)
      d.compare ? compareLine(d.compare) : null,
    ),
    link: postLink(path),
    // X and Bluesky: the ranking and the comparison, which the whole post no longer fits under their limits
    ...(d.compare ? { short: fit(`WorldPulse Week, ${span}${d.underWay ? ', so far' : ''}: the ${n === 1 ? 'top story' : `top ${n} stories`}, ranked by independent outlets. ${compareLine(d.compare)}`) } : {}),
    asOf,
  }
}

/** A story (picture: lib/story-card.tsx, storyCardText) */
export function storyPost(s: { title: string; outlets: number; verified: boolean }, path: string): Post {
  const proof = s.verified
    ? s.outlets > 1 ? `Verified: ${num(s.outlets)} independent outlets have reported it.` : 'Verified.'
    : s.outlets > 1 ? `${num(s.outlets)} outlets have reported it so far; not verified yet.` : 'One outlet has reported it so far; not verified yet.'
  return { body: paragraphs(flat(s.title), proof), link: postLink(path) }
}

/** A person, place or organization in the news (picture: lib/entity-card.tsx, entityCardText) */
export function entityPost(
  p: { entity: { name: string }; activity: { last24h: number; last7d: number }; stories: Array<{ title: string; outletCount: number; verifiedAt: string | null }> },
  path: string,
): Post {
  // the most-reported story, when its picture can draw the headline (lib/drawable.ts, as lib/entity-card.tsx)
  const lead = p.stories[0] && drawable(p.stories[0].title) ? p.stories[0] : undefined
  const proof = lead ? (lead.verifiedAt ? `verified, ${plural(lead.outletCount, 'outlet')}` : `${plural(lead.outletCount, 'outlet')} so far`) : ''
  return {
    body: paragraphs(
      `${flat(p.entity.name)} in the news: ${plural(p.activity.last24h, 'report')} in the last 24 hours, ${num(p.activity.last7d)} this week.`,
      lead ? `Most reported: ${flat(lead.title)} (${proof})` : null,
    ),
    link: postLink(path),
  }
}

/** Who was in the news this week (picture: lib/directory-card.tsx, directoryCardText); `range` = weekRange(d.generatedAt) */
export function directoryPost(
  d: { groups: Array<{ key: string; entities: Array<{ name: string; last7d: number }> }> },
  range: string,
  path = '/entities',
): Post {
  const line = (key: string, label: string) => {
    // the names its picture can draw (lib/drawable.ts, as lib/directory-card.tsx)
    const rows = (d.groups.find(g => g.key === key)?.entities ?? []).filter(e => drawable(e.name)).slice(0, 3)
    return rows.length ? `${label}: ${rows.map(e => `${flat(e.name)} (${plural(e.last7d, 'report')})`).join(', ')}` : null
  }
  const lines = [line('people', 'People'), line('places', 'Places'), line('organisations', 'Organizations')].filter(Boolean)
  return {
    body: paragraphs(`Who was in the news this week, ${range}, by reports across the outlets WorldPulse follows:`, lines.join('\n')),
    link: postLink(path),
  }
}

/** A country (picture: lib/country-card.ts, countryCardText: the same last 24 hours and newest story) */
export function countryPost(
  c: { name: string; total_signals: number; recent_signals: Array<{ title?: string }>; hourly_trend: Array<{ count: number }> },
  path: string,
): Post {
  const last24h = c.hourly_trend.slice(-24).reduce((sum, h) => sum + (Number(h.count) || 0), 0)
  const newest = c.recent_signals.find(s => typeof s.title === 'string' && s.title.length > 0)
  // the newest story, when its picture can draw the headline (lib/drawable.ts, as lib/country-card.ts)
  const lead = newest?.title && drawable(newest.title) ? newest : undefined
  return {
    body: paragraphs(
      `${flat(c.name)}: ${num(c.total_signals)} verified ${c.total_signals === 1 ? 'story' : 'stories'} this week, ${num(last24h)} in the last 24 hours.`,
      lead?.title ? `Latest: ${flat(lead.title)}` : null,
    ),
    link: postLink(path),
  }
}

/** The live map (picture: lib/map-card.tsx, mapCardText: the day's verified stories and outlets, 202 countries) */
export function mapPost(day: { verified24h: number; outlets24h: number }, path = '/map'): Post {
  return {
    body: `The world's news on one live map: ${plural(day.verified24h, 'verified story', 'verified stories')} in the last 24 hours, from ${plural(day.outlets24h, 'outlet')}, across the ${num(COUNTRIES_COVERED)} countries WorldPulse covers.`,
    link: postLink(path),
  }
}

/** "Thursday, November 12": a morning video's day, as its card says it (lib/map-day-card.tsx, dayLabel 'long') */
export function dayName(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' })
}

/** A morning video's day (picture: lib/map-day-card.tsx, dayCardText: that day's reports and outlets, 202 countries) */
export function dayPost(card: { date: string; reports: number; outlets: number }, path: string): Post {
  return {
    body: `The world in 30 seconds, ${dayName(card.date)}: ${plural(card.reports, 'report')} from ${plural(card.outlets, 'outlet')} on one map, across the ${num(COUNTRIES_COVERED)} countries WorldPulse covers.`,
    link: postLink(path),
  }
}
