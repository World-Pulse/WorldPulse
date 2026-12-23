/**
 * Automatic posts to WorldPulse's Telegram channel and Bluesky account (plan
 * G10; Devon approved both channels with automatic posting, Oct 11, 2026).
 * Each is off until its keys are on the server: TELEGRAM_BOT_TOKEN and
 * TELEGRAM_CHANNEL (the channel's @name, with the bot as an admin that can
 * post), or BLUESKY_HANDLE and BLUESKY_APP_PASSWORD (Settings → App
 * passwords; never the account password).
 *
 * X (@WorldPulse_io) since Oct 21, 2026 (plan G7; Devon: "Yes, 3 a day"):
 * off until TWITTER_API_KEY, TWITTER_API_SECRET, TWITTER_ACCESS_TOKEN and
 * TWITTER_ACCESS_SECRET are on the server (an X developer account with
 * pay-per-use credits, about $0.20 a post with a link). Three a day, at least
 * four hours apart. The old PULSE X agent, up to 15 a day, stays off.
 *
 * Every 10 minutes from 6 AM to 11 PM New York time, each channel posts the
 * highest-ranked verified story of the last 12 hours it hasn't posted yet: 3+
 * independent outlets, an English headline, not sports or culture. At most
 * PER_DAY a day per channel and GAP_MINUTES apart. A failure pauses that
 * channel for an hour, or 15 minutes when the channel's own server failed or
 * didn't answer (pauseSeconds). Each story goes out once per channel. ops-status
 * shows the result (Redis social:status).
 */

import type { FastifyInstance } from 'fastify'
import { redis } from '../db/redis'
import { db } from '../db/postgres'
import { topStories } from '../routes/stories'
import { newYorkTime } from './briefing-email'
import { outletNames, joinNames } from './outlet-names'
import { outletOf, countryLabel } from './outlets'
import { internalCallHeaders } from './internal-call'
import type { ListedStory } from './story-list'
import { isTwitterConfigured, postTweet } from './pulse/agents/twitter-client'

export type Channel = 'telegram' | 'bluesky' | 'x'

const SITE_URL = (process.env.FRONTEND_URL || 'https://world-pulse.io').replace(/\/+$/, '')
const BLUESKY_HOST = 'https://bsky.social'
const RULES: Record<Channel, { perDay: number; gapMinutes: number }> = {
  telegram: { perDay: 8, gapMinutes: 75 },
  // Every 3 hours, about 6 AM to 9 PM (Dec 19, 2026; Devon: "yes make those four changes"): 90 minutes apart, the
  // day's six posts were all out by 1:36 PM and nothing went out in the afternoon or evening
  bluesky:  { perDay: 6, gapMinutes: 180 },
  x:        { perDay: 3, gapMinutes: 240 },
}
const FIRST_HOUR = 6     // New York time
const LAST_HOUR = 22     // posts until 10:59 PM
const MIN_OUTLETS = 3
const SKIP_CATEGORIES = new Set(['other', 'sports', 'culture', 'entertainment', 'lifestyle', 'celebrity'])
const FOREIGN = /\b(de|la|le|les|des|du|et|el|los|las|und|der|die|das|il|della|che)\b/i
const POSTED_TTL = 14 * 86_400
const TICK_MS = 10 * 60_000

function configured(channel: Channel): boolean {
  if (channel === 'telegram') return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHANNEL)
  if (channel === 'bluesky') return Boolean(process.env.BLUESKY_HANDLE && process.env.BLUESKY_APP_PASSWORD)
  return isTwitterConfigured()
}

/** A headline in English: mostly Latin letters, no common French/Spanish/German/Italian words */
function english(title: string): boolean {
  const letters = title.replace(/[^\p{L}]/gu, '')
  const latin = letters.replace(/[^A-Za-z]/g, '')
  return letters.length > 0 && latin.length / letters.length >= 0.9 && !FOREIGN.test(title)
}

/** Stories worth posting, best first */
export function postableStories(stories: ListedStory[]): ListedStory[] {
  return stories.filter(s =>
    s.verifiedAt !== null &&
    s.outletCount >= MIN_OUTLETS &&
    !SKIP_CATEGORIES.has(s.category ?? 'other') &&
    english(s.title))
}

export function storyLink(s: ListedStory, channel: Channel): string {
  return `${SITE_URL}/signals/${encodeURIComponent(s.leadId)}?utm_source=${channel}&utm_medium=social&utm_campaign=auto&utm_content=${encodeURIComponent(s.leadId.slice(0, 8))}`
}

function verifiedLine(s: ListedStory): string {
  const names = outletNames(s.outlets)
  return `Verified · ${s.outletCount} outlets${names.length ? `, including ${joinNames(names)}` : ''}`
}

const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The Telegram message: headline, place, outlets, link (Telegram shows the story's card) */
export function telegramText(s: ListedStory): string {
  return [
    `<b>${escapeHtml(s.title)}</b>`,
    `${s.place ? `📍 ${escapeHtml(s.place)} · ` : ''}✓ ${escapeHtml(verifiedLine(s))}`,
    storyLink(s, 'telegram'),
  ].join('\n')
}

/*
 * Bluesky posts (Dec 19, 2026; Devon, 12:17 AM: "yes make those four changes"): they open like the X drafts in HQ
 * (the toll as newsrooms reported it, who's covering it, or the count first) instead of the headline with its
 * "Verified" line; the headline loses section labels; outlets go by their names, never their web addresses; the
 * story's place is left out (it was sometimes wrong: "China" on a US Senate hearing); and up to two hashtags close
 * the post. Before, the account's last 12 posts had no likes, reposts or replies.
 */

/** Section labels some feeds put before a headline ("International News: …", "BREAKING: …"), left off a post */
const SECTION_LABEL = /^\s*(?:(?:international|world|breaking|latest|top|national|local|business|politics|political)\s+news|breaking|exclusive|watch|live|update|updated|just in|explainer|analysis|opinion|video|photos|in pictures)\s*(?::|\||–|—|-)\s+/i

/** The headline as a post gives it, without a feed's section label ("International News: Trump vetoes …") */
export function postHeadline(title: string): string {
  const t = title.replace(SECTION_LABEL, '').trim()
  return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}` : title.trim()
}

/** Up to three outlet names, the best-known first, then the outlet directory's; a website with no name is left out */
export function postNames(s: ListedStory): string[] {
  return outletNames(s.outlets, 3, d => outletOf(d)?.name ?? null)
}

/** One value of a story's death toll: as most of its reports put it ("at least 14"), and its outlets */
export interface TollValue { text: string; value: number; outlets: number }

/** What a post can say beyond the story list, from the story's own page data */
export interface PostFacts {
  /** The dead as the newsrooms reported it, oldest first (risingToll); null when it didn't rise clearly */
  toll: TollValue[] | null
  /** The countries of the outlets that carried it in its last two days, the most outlets first */
  byCountry: Array<{ code: string; outlets: number }>
}
const NO_FACTS: PostFacts = { toll: null, byCountry: [] }

/**
 * A story's death toll as it rose, from its figures (GET /stories/:id/figures, lib/story-figures.ts): the values at
 * least 3 outlets gave, in the order they were last reported, the last three of them; only a toll that rose every
 * time, so a number one stray headline gave never makes a post (Dec 19, 2026: one outlet's "78 killed" beside 41
 * outlets' 4 for the UN peacekeepers in Syria). Null when there's no such toll.
 */
export function risingToll(figures: unknown): TollValue[] | null {
  const killed = (Array.isArray(figures) ? figures : [])
    .find(f => f && typeof f === 'object' && (f as { kind?: unknown }).kind === 'killed') as { values?: unknown } | undefined
  type Value = { value: number; text?: unknown; outlets: number; lastAt: string }
  const values = (Array.isArray(killed?.values) ? killed.values as unknown[] : [])
    .filter((v): v is Value => {
      const x = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
      return typeof x.value === 'number' && x.value > 0 && typeof x.outlets === 'number' && x.outlets >= 3
        && typeof x.lastAt === 'string' && Number.isFinite(Date.parse(x.lastAt))
    })
    .sort((a, b) => Date.parse(a.lastAt) - Date.parse(b.lastAt))
  if (values.length < 2) return null
  for (let i = 1; i < values.length; i++) if (values[i]!.value <= values[i - 1]!.value) return null
  return values.slice(-3).map(v => ({
    value: v.value, outlets: v.outlets, text: typeof v.text === 'string' && v.text.trim() ? v.text.trim() : String(v.value),
  }))
}

/** Its outlets' countries from GET /stories/:id (outletInfo), the most outlets first */
export function outletCountries(outletInfo: unknown): Array<{ code: string; outlets: number }> {
  const n = new Map<string, number>()
  for (const o of Array.isArray(outletInfo) ? outletInfo : []) {
    const c = o && typeof o === 'object' ? (o as { country?: unknown }).country : null
    if (typeof c === 'string' && /^[A-Za-z]{2}$/.test(c)) n.set(c.toUpperCase(), (n.get(c.toUpperCase()) ?? 0) + 1)
  }
  return [...n].map(([code, outlets]) => ({ code, outlets })).sort((a, b) => b.outlets - a.outlets || a.code.localeCompare(b.code))
}

/** The API itself, for a story's figures and outlets as its page gives them (startSocialPosters) */
let api: Pick<FastifyInstance, 'inject'> | null = null

/** Tests: the API the posts ask (null: none, so every post opens with the count) */
export function useApiForPosts(app: Pick<FastifyInstance, 'inject'> | null): void { api = app }

async function apiData(url: string): Promise<Record<string, unknown> | null> {
  if (!api) return null
  try {
    const res = await api.inject({ method: 'GET', url, headers: internalCallHeaders('social-posters') })
    if (res.statusCode !== 200) return null
    const body = res.json() as { data?: unknown }
    return body?.data && typeof body.data === 'object' ? body.data as Record<string, unknown> : null
  } catch {
    return null
  }
}

/** A story's toll and its outlets' countries; a lookup that fails leaves the post to open with the count */
async function storyFacts(s: ListedStory): Promise<PostFacts> {
  const id = encodeURIComponent(s.leadId)
  const [figures, story] = await Promise.all([apiData(`/api/v1/stories/${id}/figures`), apiData(`/api/v1/stories/${id}`)])
  return { toll: risingToll(figures?.figures), byCountry: outletCountries(story?.outletInfo) }
}

/**
 * The places a headline names, each with its hashtag (Dec 19, 2026: a post's place is one its headline names, never
 * the story's own place, which was sometimes wrong). Names and the words for their people; never a person's name.
 */
const PLACES: Array<[string, string[]]> = [
  ['US', ['US', 'U.S.', 'USA', 'United States']], ['UK', ['UK', 'U.K.', 'Britain', 'British', 'United Kingdom']],
  ['Canada', ['Canada', 'Canadian']], ['Mexico', ['Mexico', 'Mexican']], ['Cuba', ['Cuba', 'Cuban']],
  ['Haiti', ['Haiti', 'Haitian']], ['Venezuela', ['Venezuela', 'Venezuelan']], ['Colombia', ['Colombia', 'Colombian']],
  ['Ecuador', ['Ecuador', 'Ecuadorian']], ['Peru', ['Peru', 'Peruvian']], ['Bolivia', ['Bolivia', 'Bolivian']],
  ['Brazil', ['Brazil', 'Brazilian']], ['Argentina', ['Argentina', 'Argentine', 'Argentinian']], ['Chile', ['Chile', 'Chilean']],
  ['France', ['France', 'French']], ['Germany', ['Germany', 'German']], ['Italy', ['Italy', 'Italian']],
  ['Spain', ['Spain', 'Spanish']], ['Portugal', ['Portugal', 'Portuguese']], ['Netherlands', ['Netherlands', 'Dutch']],
  ['Belgium', ['Belgium', 'Belgian']], ['Switzerland', ['Switzerland', 'Swiss']], ['Austria', ['Austria', 'Austrian']],
  ['Poland', ['Poland', 'Polish']], ['Ukraine', ['Ukraine', 'Ukrainian']], ['Russia', ['Russia', 'Russian', 'Kremlin']],
  ['Belarus', ['Belarus', 'Belarusian']], ['Serbia', ['Serbia', 'Serbian']], ['Kosovo', ['Kosovo']], ['Greece', ['Greece', 'Greek']],
  ['Turkey', ['Turkey', 'Turkish', 'Türkiye']], ['Sweden', ['Sweden', 'Swedish']], ['Norway', ['Norway', 'Norwegian']],
  ['Denmark', ['Denmark', 'Danish']], ['Finland', ['Finland', 'Finnish']], ['Ireland', ['Ireland', 'Irish']],
  ['Hungary', ['Hungary', 'Hungarian']], ['Romania', ['Romania', 'Romanian']], ['Moldova', ['Moldova', 'Moldovan']],
  ['Georgia', ['Tbilisi']], ['Armenia', ['Armenia', 'Armenian']], ['Azerbaijan', ['Azerbaijan', 'Azerbaijani']],
  ['Israel', ['Israel', 'Israeli', 'Israelis']], ['Gaza', ['Gaza']], ['WestBank', ['West Bank']], ['Lebanon', ['Lebanon', 'Lebanese']],
  ['Syria', ['Syria', 'Syrian']], ['Jordan', ['Amman']], ['Iraq', ['Iraq', 'Iraqi']], ['Iran', ['Iran', 'Iranian']],
  ['SaudiArabia', ['Saudi Arabia', 'Saudi']], ['Yemen', ['Yemen', 'Yemeni']], ['UAE', ['UAE', 'United Arab Emirates', 'Emirati']],
  ['Qatar', ['Qatar', 'Qatari']], ['Egypt', ['Egypt', 'Egyptian']], ['Libya', ['Libya', 'Libyan']], ['Tunisia', ['Tunisia', 'Tunisian']],
  ['Algeria', ['Algeria', 'Algerian']], ['Morocco', ['Morocco', 'Moroccan']], ['Sudan', ['Sudan', 'Sudanese']],
  ['SouthSudan', ['South Sudan']], ['Ethiopia', ['Ethiopia', 'Ethiopian']], ['Somalia', ['Somalia', 'Somali']],
  ['Kenya', ['Kenya', 'Kenyan']], ['Uganda', ['Uganda', 'Ugandan']], ['Nigeria', ['Nigeria', 'Nigerian']],
  ['Ghana', ['Ghana', 'Ghanaian']], ['Mali', ['Mali', 'Malian']], ['BurkinaFaso', ['Burkina Faso']], ['Niger', ['Niger']],
  ['DRCongo', ['DR Congo', 'Democratic Republic of Congo', 'Democratic Republic of the Congo', 'Congolese']],
  ['SouthAfrica', ['South Africa', 'South African']], ['Mozambique', ['Mozambique']], ['Zimbabwe', ['Zimbabwe', 'Zimbabwean']],
  ['Afghanistan', ['Afghanistan', 'Afghan']], ['Pakistan', ['Pakistan', 'Pakistani']], ['India', ['India', 'Indian']],
  ['Bangladesh', ['Bangladesh', 'Bangladeshi']], ['SriLanka', ['Sri Lanka', 'Sri Lankan']], ['Nepal', ['Nepal', 'Nepali', 'Nepalese']],
  ['China', ['China', 'Chinese', 'Beijing']], ['Taiwan', ['Taiwan', 'Taiwanese']], ['HongKong', ['Hong Kong']],
  ['Japan', ['Japan', 'Japanese']], ['SouthKorea', ['South Korea', 'South Korean', 'Seoul']],
  ['NorthKorea', ['North Korea', 'North Korean', 'Pyongyang']], ['Mongolia', ['Mongolia', 'Mongolian']],
  ['Myanmar', ['Myanmar']], ['Thailand', ['Thailand', 'Thai']], ['Vietnam', ['Vietnam', 'Vietnamese']],
  ['Cambodia', ['Cambodia', 'Cambodian']], ['Philippines', ['Philippines', 'Philippine', 'Filipino']],
  ['Malaysia', ['Malaysia', 'Malaysian']], ['Singapore', ['Singapore']], ['Indonesia', ['Indonesia', 'Indonesian']],
  ['Australia', ['Australia', 'Australian']], ['NewZealand', ['New Zealand']], ['PapuaNewGuinea', ['Papua New Guinea']],
  ['Kazakhstan', ['Kazakhstan', 'Kazakh']], ['Uzbekistan', ['Uzbekistan', 'Uzbek']],
]
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const PLACE_RES = PLACES.map(([tag, words]) => [tag, new RegExp(
  `(?<![\\p{L}\\p{N}.])(?:${[...words].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'u')] as const)

/** A headline's topic, as a hashtag: disasters, wars and votes, never a person */
const TOPICS: Array<[string, RegExp]> = [
  ['Earthquake', /\b(?:earthquakes?|quakes?|tremors?)\b/i], ['Tsunami', /\btsunamis?\b/i],
  ['Floods', /\b(?:floods?|flooding)\b/i], ['Wildfire', /\b(?:wild|bush)fires?\b/i], ['Landslide', /\b(?:land|mud)slides?\b/i],
  ['Volcano', /\b(?:volcano(?:es)?|volcanic|eruptions?)\b/i], ['Hurricane', /\bhurricanes?\b/i], ['Typhoon', /\btyphoons?\b/i],
  ['Cyclone', /\bcyclones?\b/i], ['Ceasefire', /\bcease-?fires?\b/i], ['Election', /\belections?\b/i],
  ['Sanctions', /\bsanctions?\b/i], ['Tariffs', /\btariffs?\b/i], ['Ebola', /\bebola\b/i], ['Cholera', /\bcholera\b/i],
  ['Mpox', /\bmpox\b/i], ['Measles', /\bmeasles\b/i], ['Houthis', /\bhouthis?\b/i], ['Coup', /\bcoup\b/i],
  ['Protests', /\b(?:protests?|protesters?)\b/i], ['Migrants', /\bmigrants?\b/i], ['Refugees', /\brefugees?\b/i],
  ['Hostages', /\bhostages?\b/i],
]

/**
 * Up to two hashtags for a headline, as HQ's X drafts take them (Oct 17, 2026, Devon: "add hashtags to these posts for
 * me"): the first place it names, then its topic or the second place it names. None when it names neither.
 */
export function postTags(headline: string): string[] {
  // names that only look like a country's ("New Mexico", "the Indian Ocean")
  const h = headline.replace(/Indian Ocean|Niger Delta|New Mexico|Gulf of Mexico/g, m => ' '.repeat(m.length))
  const found: Array<{ tag: string; start: number; end: number }> = []
  for (const [tag, re] of PLACE_RES) {
    const m = re.exec(h)
    if (m) found.push({ tag, start: m.index, end: m.index + m[0].length })
  }
  // a name inside a longer one is that one ("Sudan" in "South Sudan")
  const places = found
    .filter(f => !found.some(g => g !== f && g.start <= f.start && g.end >= f.end && g.end - g.start > f.end - f.start))
    .sort((a, b) => a.start - b.start)
    .map(p => p.tag)
  const topic = TOPICS.find(([, re]) => re.test(headline))?.[0]
  return [...new Set([places[0], topic ?? places[1]].filter((t): t is string => Boolean(t)))]
}

/** The hashtags' places in the post, as Bluesky marks them (byte offsets in UTF-8), so they work as tags */
export function tagFacets(text: string, tags: string[]): Array<Record<string, unknown>> {
  const enc = new TextEncoder()
  const out: Array<Record<string, unknown>> = []
  let from = text.lastIndexOf('\n') + 1   // the tags close the post, on its last line
  for (const tag of tags) {
    const i = text.indexOf(`#${tag}`, from)
    if (i < 0) continue
    const byteStart = enc.encode(text.slice(0, i)).length
    out.push({ index: { byteStart, byteEnd: byteStart + enc.encode(`#${tag}`).length }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag }] })
    from = i + tag.length + 1
  }
  return out
}

/** Bluesky counts graphemes (a flag is one) */
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' })
const graphemes = (t: string): string[] => [...GRAPHEMES.segment(t)].map(g => g.segment)
const clip = (t: string, room: number): string => {
  const g = graphemes(t)
  return g.length <= room ? t : `${g.slice(0, Math.max(0, room - 1)).join('').trimEnd()}…`
}

const flag = (code: string): string => String.fromCodePoint(...[...code.toUpperCase()].map(ch => 0x1F1E6 + ch.charCodeAt(0) - 65))
const SHORT_COUNTRY: Record<string, string> = { US: 'US', GB: 'UK', AE: 'UAE', CD: 'DR Congo' }
const countryName = (code: string): string => SHORT_COUNTRY[code] ?? countryLabel(code, false)

/** "207 outlets in 53 countries" */
function countLine(s: ListedStory): string {
  const n = s.outletCount
  return `${n} outlet${n === 1 ? '' : 's'}${s.countries >= 2 ? ` in ${s.countries} countries` : ''}`
}

/** The card under the post: its outlet count, with names, never web addresses */
function cardLine(s: ListedStory): string {
  const names = postNames(s)
  return `Verified · ${countLine(s)}${names.length ? `, including ${joinNames(names)}` : ''}`
}

export type BlueskyFormat = 'toll' | 'who' | 'count'

/**
 * Which opening a post takes: the toll whenever it rose clearly; who's covering it on every other post of the day
 * when its outlets are spread over 4+ countries with 2+ outlets each; else the count first
 */
export function blueskyFormat(facts: PostFacts, postOfDay: number): BlueskyFormat {
  if (facts.toll) return 'toll'
  const c = facts.byCountry
  if (c.length >= 4 && c[3]!.outlets >= 2 && postOfDay % 2 === 1) return 'who'
  return 'count'
}

/** A Bluesky post: at most 300 graphemes, the link in the card under it, the hashtags on its last line */
export function blueskyDraft(s: ListedStory, facts: PostFacts = NO_FACTS, postOfDay = 0): { text: string; tags: string[]; format: BlueskyFormat } {
  const format = blueskyFormat(facts, postOfDay)
  const headline = postHeadline(s.title)
  const tags = postTags(headline)
  const tagLine = tags.length ? `\n\n${tags.map(t => `#${t}`).join(' ')}` : ''
  let before = ''
  let after = ''
  if (format === 'toll') {
    const toll = facts.toll!
    const rows = toll.map((v, i) => `${v.text} dead (${v.outlets} outlets${i === toll.length - 1 ? ', the latest' : ''})`)
    after = `\n\nThe toll as newsrooms reported it:\n${rows.join('\n')}\n\n${countLine(s)} have reported it.`
  } else if (format === 'who') {
    before = `Who's covering it? ${countLine(s)}.\n\n`
    after = `\n\n${facts.byCountry.slice(0, 4).map(c => `${flag(c.code)} ${countryName(c.code)} ${c.outlets}`).join('\n')}`
  } else {
    const names = postNames(s)
    before = `${countLine(s)} ${s.outletCount === 1 ? 'has' : 'have'} reported this:\n\n`
    after = names.length ? `\n\nIncluding ${joinNames(names)}.` : ''
  }
  const room = 300 - graphemes(`${before}${after}${tagLine}`).length
  return { text: `${before}${clip(headline, room)}${after}${tagLine}`, tags, format }
}

/** A Bluesky post's text (blueskyDraft) */
export function blueskyText(s: ListedStory, facts: PostFacts = NO_FACTS, postOfDay = 0): string {
  return blueskyDraft(s, facts, postOfDay).text
}

/** X counts a link as 23 characters, whatever its length; 280 in all */
const X_LINK = 23
export function xText(s: ListedStory): string {
  const tail = `\n\n✓ ${verifiedLine(s)}${s.place ? ` · ${s.place}` : ''}`
  const room = 280 - X_LINK - 1 - [...tail].length
  const title = [...s.title].length > room ? `${[...s.title].slice(0, Math.max(0, room - 1)).join('').trimEnd()}…` : s.title
  return `${title}${tail}\n${storyLink(s, 'x')}`
}

async function xPost(s: ListedStory): Promise<void> {
  const r = await postTweet(xText(s))
  if (!r.success) throw new Error(`X: ${String(r.error ?? 'no answer').slice(0, 120)}`)
}

async function telegramPost(s: ListedStory): Promise<void> {
  const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHANNEL, text: telegramText(s), parse_mode: 'HTML' }),
    signal: AbortSignal.timeout(15_000),
  })
  const body = await res.json().catch(() => null) as { ok?: boolean; description?: string } | null
  if (!res.ok || !body?.ok) throw new Error(`Telegram ${res.status}: ${String(body?.description ?? 'no answer').slice(0, 120)}`)
}

async function bsky<T>(path: string, init: RequestInit, server: string = BLUESKY_HOST): Promise<T> {
  const res = await fetch(`${server}/xrpc/${path}`, { ...init, signal: AbortSignal.timeout(20_000) })
  const body = await res.json().catch(() => null) as (T & { message?: string }) | null
  if (!res.ok || !body) throw new Error(`Bluesky ${path.split('?')[0]} ${res.status}: ${String(body?.message ?? 'no answer').slice(0, 120)}`)
  return body
}

/**
 * The account's own server (its PDS), named in the DID document Bluesky's sign-in answers with, so the picture and
 * the post go to it straight rather than through bsky.social, as Bluesky's own app does (Nov 25, 2026: the second
 * post, at 4:16 PM, failed at "com.atproto.repo.createRecord 502: UpstreamFailure", bsky.social's call on to the
 * account's server). bsky.social when the document names no https server.
 */
export function blueskyServer(didDoc: unknown): string {
  const services = (didDoc && typeof didDoc === 'object' ? (didDoc as { service?: unknown }).service : null)
  if (!Array.isArray(services)) return BLUESKY_HOST
  for (const s of services) {
    const { id, type, serviceEndpoint } = (s && typeof s === 'object' ? s : {}) as { id?: unknown; type?: unknown; serviceEndpoint?: unknown }
    if (typeof id === 'string' && id.endsWith('#atproto_pds') && type === 'AtprotoPersonalDataServer'
      && typeof serviceEndpoint === 'string' && /^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(serviceEndpoint)) {
      return serviceEndpoint.replace(/\/$/, '')
    }
  }
  return BLUESKY_HOST
}

/**
 * Whether the account's latest posts already link this story (an answer like a 502 can come after the post was
 * saved, and the next try would post it twice). A check that fails is no reason not to post.
 */
async function blueskyHasPosted(server: string, did: string, link: string): Promise<boolean> {
  try {
    const page = await bsky<{ records?: Array<{ value?: { embed?: { external?: { uri?: unknown } } } }> }>(
      `com.atproto.repo.listRecords?repo=${encodeURIComponent(did)}&collection=app.bsky.feed.post&limit=10`, { method: 'GET' }, server)
    return (page.records ?? []).some(r => r?.value?.embed?.external?.uri === link)
  } catch {
    return false
  }
}

/**
 * How long a channel waits after a failed try: 15 minutes when the channel's own server failed (a 5xx answer) or
 * didn't answer in time, which usually passes in minutes (Nov 25, 2026: Bluesky's 502 at 4:16 PM held the second
 * post for an hour); an hour for anything else, such as a refused sign-in or a rate limit.
 */
export function pauseSeconds(message: string): number {
  return / 5\d\d: /.test(message) || /timeout|timed out|aborted|fetch failed/i.test(message) ? 900 : 3600
}

/**
 * The handle as Bluesky's sign-in takes it (Oct 30, 2026: the first post, at 6:02 AM New York time, was
 * refused with "Invalid identifier or password"). A handle is often copied as the profile shows it,
 * "@name.bsky.social", with a space around it, or as the profile's address; a bare "name" is
 * name.bsky.social. An email address or a did: is used as given.
 */
export function blueskyIdentifier(raw: string | undefined): string {
  let v = (raw || '').trim()
  const profile = /^https?:\/\/(?:www\.)?bsky\.app\/profile\/([^/?#\s]+)/i.exec(v)
  if (profile?.[1]) v = profile[1]
  v = v.replace(/^@+/, '')
  if (v && !v.includes('.') && !v.includes('@') && !v.startsWith('did:')) v += '.bsky.social'
  return v
}

/**
 * What a refused sign-in was given, safe for the status file (Nov 25, 2026: every sign-in since Oct 30 was
 * refused with "Invalid identifier or password", with three different sets of keys): the name it signed in
 * with when that is a handle or a did: (both public; an email address is only called one), and whether the
 * password has an app password's form (four groups of four letters or digits, xxxx-xxxx-xxxx-xxxx). Never
 * the password itself.
 */
export function blueskySignInShape(identifier: string, password: string): string {
  // a name holding an app password (the two keys swapped) is never shown either
  const swapped = /[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}/i.test(identifier) || (password.length > 0 && identifier.includes(password))
  const who = identifier.includes('@') ? 'an email address'
    : swapped ? 'a name in app-password form (the two keys may be swapped)'
    : /^(did:[a-z0-9]+:[A-Za-z0-9._:-]{1,200}|[A-Za-z0-9.-]{1,253})$/.test(identifier) ? `"${identifier}"`
    : 'a name that is neither a handle nor a did'
  const form = /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/.test(password)
    ? 'in app-password form' : `not in app-password form (${password.length} characters)`
  return `as ${who}; password ${form}`
}

async function blueskyPost(s: ListedStory, postOfDay = 0): Promise<void> {
  const identifier = blueskyIdentifier(process.env.BLUESKY_HANDLE)
  const password = (process.env.BLUESKY_APP_PASSWORD || '').trim()
  let session: { accessJwt: string; did: string; didDoc?: unknown }
  try {
    session = await bsky<{ accessJwt: string; did: string; didDoc?: unknown }>('com.atproto.server.createSession', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    })
  } catch (err) {
    const message = String((err as Error)?.message ?? err)
    if (/ 401: /.test(message)) throw new Error(`${message.slice(0, 90)} (${blueskySignInShape(identifier, password)})`)
    throw err
  }
  const auth = { Authorization: `Bearer ${session.accessJwt}` }
  const server = blueskyServer(session.didDoc)
  const link = storyLink(s, 'bluesky')
  // Already on the account (a try whose answer was lost): counted as posted, not posted twice
  if (await blueskyHasPosted(server, session.did, link)) return
  // What the post opens with: the toll, who's covering it or the count (Dec 19, 2026)
  const draft = blueskyDraft(s, await storyFacts(s), postOfDay)
  const facets = tagFacets(draft.text, draft.tags)
  // The story's own card as the link preview (Bluesky doesn't fetch cards itself)
  let thumb: unknown
  const img = await fetch(`${SITE_URL}/signals/${encodeURIComponent(s.leadId)}/opengraph-image`, { signal: AbortSignal.timeout(20_000) })
    .catch(() => null)
  if (img?.ok) {
    const bytes = new Uint8Array(await img.arrayBuffer())
    if (bytes.length > 0 && bytes.length < 950_000) {
      thumb = (await bsky<{ blob: unknown }>('com.atproto.repo.uploadBlob', {
        method: 'POST', headers: { ...auth, 'Content-Type': 'image/png' }, body: bytes,
      }, server)).blob
    }
  }
  await bsky('com.atproto.repo.createRecord', {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      repo: session.did,
      collection: 'app.bsky.feed.post',
      record: {
        $type: 'app.bsky.feed.post',
        text: draft.text,
        ...(facets.length ? { facets } : {}),
        createdAt: new Date().toISOString(),
        langs: ['en'],
        embed: {
          $type: 'app.bsky.embed.external',
          external: { uri: link, title: postHeadline(s.title).slice(0, 300), description: cardLine(s), ...(thumb ? { thumb } : {}) },
        },
      },
    }),
  }, server)
}

/** Each channel's poster: the story, and how many posts the channel has made today before it */
const POSTERS: Record<Channel, (s: ListedStory, postOfDay: number) => Promise<void>> = { telegram: telegramPost, bluesky: blueskyPost, x: xPost }
const status: Record<string, unknown> = {}

/**
 * Each channel's last real try, posted or refused, kept in Redis for a week (Nov 25, 2026: the status file
 * read "paused after an error" with no error beside it, the try's record gone from the in-memory status
 * before it was shown), and the minutes its pause has left. The status file shows both as last_tries.
 */
const LAST_TRY_TTL = 7 * 86_400
async function noteTry(channel: Channel, now: Date, outcome: string): Promise<void> {
  await redis.set(`social:${channel}:last_try`, JSON.stringify({ at: now.toISOString(), outcome: outcome.slice(0, 200) }), 'EX', LAST_TRY_TTL)
    .catch(() => {})
}
async function lastTries(channels: Channel[]): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {}
  for (const c of channels) {
    let record: Record<string, unknown> = {}
    try {
      const raw = await redis.get(`social:${c}:last_try`)
      if (raw) record = JSON.parse(raw) as Record<string, unknown>
    } catch { /* a help, never a failure */ }
    try {
      const left = Number(await redis.ttl(`social:${c}:pause`))
      if (left > 0) record.paused_minutes_left = Math.ceil(left / 60)
    } catch { /* idem */ }
    if (Object.keys(record).length > 0) out[c] = record
  }
  return out
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * What a channel has posted: the ids it saved (each story's lead, and since Nov 27, 2026 the story's own id too) and
 * the stories those leads belong to. A story's lead can change after it goes out: the Cairo fuel tanker fire went to
 * Bluesky on Nov 27 under the News Today report, and by evening its lead was "Egypt arrests driver accused of causing
 * deadly Cairo fuel tanker crash", which the lead alone would have let out a second time. A failed lookup leaves the
 * saved ids (exported for tests).
 */
export async function postedIds(saved: string[]): Promise<Set<string>> {
  const out = new Set(saved)
  const leads = saved.filter(id => UUID_RE.test(id)).slice(-500)
  if (leads.length === 0) return out
  try {
    const rows = await db('signals').whereIn('id', leads).whereNotNull('story_id').select('story_id') as Array<{ story_id: unknown }>
    for (const r of rows) if (r.story_id) out.add(String(r.story_id))
  } catch { /* the saved ids alone */ }
  return out
}

/** One pass: each configured channel posts at most one story (exported for tests) */
export async function runSocialPosts(now: Date = new Date()): Promise<Record<Channel, string>> {
  const result = { telegram: 'off', bluesky: 'off', x: 'off' } as Record<Channel, string>
  const ny = newYorkTime(now)
  const channels = (Object.keys(RULES) as Channel[]).filter(configured)
  if (channels.length === 0) return result
  if (ny.hour < FIRST_HOUR || ny.hour > LAST_HOUR) {
    for (const c of channels) result[c] = 'quiet hours'
    return result
  }
  const stories = postableStories(await topStories(12, 20))
  for (const channel of channels) {
    const key = (k: string) => `social:${channel}:${k}`
    try {
      if (await redis.get(key('pause'))) { result[channel] = 'paused after an error'; continue }
      const today = Number(await redis.get(key(`count:${ny.date}`))) || 0
      if (today >= RULES[channel].perDay) { result[channel] = 'daily limit reached'; continue }
      const last = Number(await redis.get(key('last'))) || 0
      if (now.getTime() - last < RULES[channel].gapMinutes * 60_000) { result[channel] = 'waiting between posts'; continue }
      const posted = await postedIds(await redis.smembers(key('posted')))
      const story = stories.find(s => !posted.has(s.id) && !posted.has(s.leadId))
      if (!story) { result[channel] = 'nothing new to post'; continue }
      // Only one process posts for a channel at a time
      if ((await redis.set(key('lock'), '1', 'EX', 120, 'NX')) !== 'OK') { result[channel] = 'busy'; continue }
      try {
        await POSTERS[channel](story, today)
      } finally {
        await redis.del(key('lock'))
      }
      await redis.sadd(key('posted'), story.leadId, story.id)
      await redis.expire(key('posted'), POSTED_TTL)
      await redis.incr(key(`count:${ny.date}`))
      await redis.expire(key(`count:${ny.date}`), 2 * 86_400)
      await redis.set(key('last'), String(now.getTime()))
      result[channel] = `posted: ${story.title.slice(0, 80)}`
      status[channel] = { last_at: now.toISOString(), last_title: story.title.slice(0, 120), today: today + 1, last_error: null }
      await noteTry(channel, now, result[channel])
    } catch (err) {
      const message = String((err as Error)?.message ?? err).replace(/bot\d+:[\w-]+/g, 'bot***').slice(0, 160)
      const pause = pauseSeconds(message)
      await redis.set(key('pause'), '1', 'EX', pause).catch(() => {})
      result[channel] = `error: ${message}`
      status[channel] = { ...(status[channel] as object ?? {}), last_error: message, error_at: now.toISOString() }
      await noteTry(channel, now, `error: ${message}`)
      console.error(`[SOCIAL] ${channel} post failed; paused for ${pause / 60} minutes: ${message}`)
    }
  }
  // What each channel did this pass ("paused after an error", "waiting between posts", "posted: ..."), so the
  // status file shows why nothing went out (Oct 30, 2026: after Bluesky's refused sign-ins, hours with no post
  // and no error said nothing either way)
  status.last_pass = { at: now.toISOString(), ...Object.fromEntries(channels.map(c => [c, result[c].slice(0, 120)])) }
  status.last_tries = await lastTries(channels)
  await redis.set('social:status', JSON.stringify(status), 'EX', 2 * 86_400).catch(() => {})
  return result
}

/** A pass that failed before any channel was tried (the stories query, say), recorded like the others */
async function notePassFailed(err: unknown, now: Date = new Date()): Promise<void> {
  console.error('[SOCIAL] pass failed:', err)
  status.last_pass = { at: now.toISOString(), failed: String((err as Error)?.message ?? err).replace(/bot\d+:[\w-]+/g, 'bot***').slice(0, 160) }
  await redis.set('social:status', JSON.stringify(status), 'EX', 2 * 86_400).catch(() => {})
}

let timer: ReturnType<typeof setInterval> | null = null

/** `app`: the API itself, which Bluesky posts ask for a story's toll and outlets (as its page gives them) */
export function startSocialPosters(app?: Pick<FastifyInstance, 'inject'>): void {
  if (app) api = app
  if (timer) return
  const on = (Object.keys(RULES) as Channel[]).filter(configured)
  console.log(on.length ? `[SOCIAL] Automatic posts on for: ${on.join(', ')}` : '[SOCIAL] Automatic posts off (no Telegram, Bluesky or X keys)')
  if (!on.length) return
  timer = setInterval(() => { void runSocialPosts().catch(err => notePassFailed(err)) }, TICK_MS)
}

export function stopSocialPosters(): void {
  if (timer) { clearInterval(timer); timer = null }
}
