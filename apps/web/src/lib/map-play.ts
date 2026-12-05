/**
 * Play mode of the map's Replay (plan G9, slice 1): /map?play=24h plays the
 * window once in about a minute with a caption for each moment, so it can be
 * screen-recorded for a short video. &frame=vertical crops to a 9:16 phone frame.
 */

export const PLAY_RANGES = ['1h', '6h', '24h', '7d', '30d'] as const
export const PLAY_TOTAL_MS = 60_000
const MIN_STEP_MS = 150
const MAX_STEP_MS = 3_000
const CAPTION_MAX = 140
/** An empty moment keeps the last caption for at most this many steps */
const CAPTION_HOLD_STEPS = 3

export interface PlayBucket {
  t: string
  signals: Array<{ title: string; severity: string; status?: string; is_breaking: boolean }>
}

export interface PlayCaption {
  title: string
  severity: string
  verified: boolean
}

/** ?play=24h → '24h'; ?play=1 (or empty) → the last 24 hours; anything else → no play mode */
export function parsePlayParam(value: string | null): string | null {
  if (value === null) return null
  if (value === '' || value === '1' || value === 'true') return '24h'
  return (PLAY_RANGES as readonly string[]).includes(value) ? value : null
}

/** How long each step lasts so the whole window plays in about a minute (or in `totalMs`), `slow` times slower */
export function playStepMs(bucketCount: number, totalMs: number = PLAY_TOTAL_MS, slow = 1): number {
  if (bucketCount <= 0) return MAX_STEP_MS * slow
  return Math.min(MAX_STEP_MS * slow, Math.max(MIN_STEP_MS * slow, Math.round((totalMs * slow) / bucketCount)))
}

/**
 * How far a playback tick moves (Oct 31, 2026, G9): the steps to take and the new time of the last step.
 * In play mode (`catchUp`) the replay keeps its length whatever the frame rate: a slow frame takes every
 * step it covered and the leftover carries over. Taking one step a frame at most, the 5:30 AM recording
 * on a busy server ran 2.5 times slow and reached the recorder's 2-minute limit at midnight of its 24
 * hours, before the closing card. The timeline a reader plays still takes one step a tick.
 */
export function playbackAdvance(now: number, lastTick: number, intervalMs: number, catchUp: boolean): { steps: number; lastTick: number } {
  const elapsed = now - lastTick
  if (!(intervalMs > 0) || !(elapsed >= intervalMs)) return { steps: 0, lastTick }
  if (!catchUp) return { steps: 1, lastTick: now }
  const steps = Math.floor(elapsed / intervalMs)
  return { steps, lastTick: lastTick + steps * intervalMs }
}

const SEVERITY_RANK: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 }

function rank(s: PlayBucket['signals'][number]): number {
  return (s.status === 'verified' ? 100 : 0) + (SEVERITY_RANK[s.severity] ?? 0) * 10 + (s.is_breaking ? 5 : 0)
}

/** The headline of one moment: verified first, then the most severe, breaking breaking ties */
export function pickCaption(bucket: PlayBucket | undefined): PlayCaption | null {
  if (!bucket) return null
  let best: PlayBucket['signals'][number] | null = null
  for (const s of bucket.signals) {
    if (!s.title || !s.title.trim()) continue
    if (!best || rank(s) > rank(best)) best = s
  }
  if (!best) return null
  const title = best.title.trim()
  return {
    title: title.length > CAPTION_MAX ? `${title.slice(0, CAPTION_MAX - 1).trimEnd()}…` : title,
    severity: best.severity,
    verified: best.status === 'verified',
  }
}

/** The caption at a step; a quiet moment keeps the last headline for a few steps, then none */
export function captionAt(buckets: PlayBucket[], index: number): PlayCaption | null {
  for (let i = Math.min(index, buckets.length - 1); i >= 0 && i > index - CAPTION_HOLD_STEPS; i--) {
    const c = pickCaption(buckets[i])
    if (c) return c
  }
  return null
}

// ── The video's shape (Oct 30, 2026; Devon: "The video is kind of lame, add some more layers, make it more
// exciting"): a title card while the map and the day's data load, the replay with the camera flying to the
// story of the moment, then the day's most-reported stories. The recorder waits for data-play-done.

export type PlayPhase = 'intro' | 'play' | 'outro'
/** The title card stays this long once the map and the day's data are ready */
export const PLAY_INTRO_MS = 2_800
/** The closing card's time on screen before the recording may stop */
export const PLAY_OUTRO_MS = 6_000
/** The camera flies to a new story at most this often */
export const TOUR_EVERY_MS = 4_500

/**
 * The video's length in seconds (Oct 31, 2026; Devon: "shorten the video ... to 30 seconds so the quality is
 * higher and crisp drawing more attention"): ?len=30 plays the day in what the title card and the closing card
 * leave of 30 s. Absent or out of range (15 to 120): null, the minute of replay as before
 */
export function parsePlayLength(value: string | null): number | null {
  if (value === null || value.trim() === '') return null
  const n = Number(value)
  return Number.isInteger(n) && n >= 15 && n <= 120 ? n : null
}

/** The replay's own length in a video of `lengthSec` seconds: what the title card and the closing card leave, 10 s at least */
export function playReplayMs(lengthSec: number): number {
  return Math.max(10_000, lengthSec * 1000 - PLAY_INTRO_MS - PLAY_OUTRO_MS)
}

/**
 * ?slow=20: everything in play mode (the replay, the title and closing cards, the camera's flights, the cards'
 * animations) runs that many times slower, for the recorder (Oct 31, 2026). The server draws the map in software
 * at 2 or 3 frames a second; filmed 20 times slower and sped back up, the video plays smoothly. 1 to 40, else 1
 */
export function parsePlaySlow(value: string | null): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= 40 ? n : 1
}
/** How many moments back the camera looks for its next story */
const TOUR_LOOKBACK = 6
/**
 * The camera's next story is at least this far from the last one when any is (Oct 30, 2026: the first video sat on
 * Indonesia's middle for 25 s, where every report placed only "Indonesia" is pinned)
 */
export const TOUR_MIN_HOP_KM = 1_200

export interface TourSignal {
  id: string
  lat: number
  lng: number
  title: string
  severity: string
  status?: string
  is_breaking: boolean
  /** Its story, when it is one of several reports of one (the timeline API, Nov 8, 2026) */
  story?: string
}

/** The story a report belongs to: its own id when the timeline doesn't say */
export const storyKeyOf = (s: Pick<TourSignal, 'id' | 'story'>): string => s.story || s.id

/** Great-circle distance in km */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * The story the camera visits next: of the last few moments, the best-ranked report with a place (verified first,
 * then the most severe, breaking breaking ties) that the camera hasn't visited (`exclude`: the ids it has, or the
 * one it is at), at least TOUR_MIN_HOP_KM from where it is (`from`) when any such report is there
 */
export function pickTourStop(
  buckets: Array<{ signals: TourSignal[] }>,
  index: number,
  exclude: ReadonlySet<string> | string | null = null,
  from: { lat: number; lng: number } | null = null,
): TourSignal | null {
  // a report, or its story, already visited (two reports of one story are one visit)
  const skipOne = (id: string) => (typeof exclude === 'string' ? id === exclude : exclude?.has(id) ?? false)
  const skip = (id: string, story?: string) => skipOne(id) || (story ? skipOne(story) : false)
  let best: TourSignal | null = null
  let bestFar: TourSignal | null = null
  for (let i = Math.min(index, buckets.length - 1); i >= 0 && i > index - TOUR_LOOKBACK; i--) {
    for (const s of buckets[i]?.signals ?? []) {
      if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng) || (s.lat === 0 && s.lng === 0)) continue
      if (skip(s.id, s.story) || !s.title?.trim()) continue
      if (!best || rank(s) > rank(best)) best = s
      if (from && distanceKm(from, s) >= TOUR_MIN_HOP_KM && (!bestFar || rank(s) > rank(bestFar))) bestFar = s
    }
  }
  return bestFar ?? best
}

/**
 * The caption for the story the camera is at, so the headline and the place on screen match; the story's own
 * headline when the day's stories list has it (`storyTitles`, by story id), so the caption says what the closing
 * card says (Nov 8, 2026: the Krakow shooting's caption read one report's "nine dead", the card the story's six)
 */
export function tourCaption(stop: TourSignal, storyTitles?: ReadonlyMap<string, string> | null): PlayCaption {
  const title = (storyTitles?.get(storyKeyOf(stop))?.trim() || stop.title).trim()
  return {
    title: title.length > CAPTION_MAX ? `${title.slice(0, CAPTION_MAX - 1).trimEnd()}…` : title,
    severity: stop.severity,
    verified: stop.status === 'verified',
  }
}

// ── The story tour (Nov 22, 2026; Devon on Grok's read of the video, "it should be 1, 2, and 3": a hook in the
// first 2 to 3 seconds, one or two stories held longer with a clear English headline, an end card with the map's
// address, and a 15-second cut). The video opens on the day's most-reported story and visits the top stories in
// turn, each with its subject, its country, and how many outlets and countries carry it.

/** Stories the tour visits at most, and at least (with fewer the camera picks moments as before) */
export const TOUR_STORIES_MAX = 5
export const TOUR_STORIES_MIN = 3
/** The play mode's start waits this long at most for the map's points, which place the tour's stories (Nov 26, 2026) */
export const TOUR_POINTS_WAIT_MS = 60_000
/** Subjects the tour leaves out (as HQ's X drafts do) */
const TOUR_SKIP_CATEGORIES = new Set(['other', 'sports', 'culture', 'entertainment', 'lifestyle', 'celebrity'])

const ENGLISH_WORDS = /\b(the|of|to|and|for|on|in|with|after|over|says|said|from|at|by|is|are|as|has|have|was|were|will|into|amid|new)\b/gi
// Small words of other languages, counted only in lower case: in English headlines they come as names ("El Chapo",
// "Le Pen", "Las Vegas"), in other languages' headlines mid-sentence ("sismo de magnitud 6,7 en Perú")
const OTHER_WORDS = /\b(de|la|le|les|des|du|et|el|los|las|und|der|das|il|della|che|em|do|da|dos|um|uma|com|para|por|pelo|pela|en|con|una|uno|del|y|sobre|tras|nel|per|sul|dei|au|aux|dans|pour|avec|sur|zu|im|ein|eine|nach|bei|di|yang|ke|dari|untuk|ng|mga|och|og|ile|bir)\b/g

/**
 * A headline in English (the test HQ's X drafts use): in Latin letters, with more small English words ("the",
 * "after") than other languages' ("de", "em"), or with neither and no letter outside plain ASCII
 */
export function isEnglishHeadline(title: string): boolean {
  const t = (title ?? '').trim()
  if (t.length < 20) return false
  const letters = t.match(/\p{L}/gu) ?? []
  if (!letters.length) return false
  const ascii = letters.filter(ch => ch.charCodeAt(0) < 128).length
  if (ascii < 0.9 * letters.length) return false
  const other = (t.replace('von der Leyen', '').match(OTHER_WORDS) ?? []).length
  const ours = (t.match(ENGLISH_WORDS) ?? []).length
  return ours > other || (ours === 0 && other === 0 && ascii === letters.length)
}

/** One of the day's stories, as /api/v1/stories gives it */
export interface DayStory {
  id: string
  /** Its lead report, whose headline it carries (a map point may be it: pickTourStories) */
  leadId?: string
  title: string
  outlets: number
  countries: number
  category?: string
  /** ISO 3166 alpha-2 */
  country?: string
  severity?: string
  firstSeenAt?: string
  verifiedAt?: string | null
}

export interface TourStory extends DayStory {
  lat: number
  lng: number
}

const clipTitle = (t: string) => (t.length > CAPTION_MAX ? `${t.slice(0, CAPTION_MAX - 1).trimEnd()}…` : t)

const placed = (s: { lat: number; lng: number }) => Number.isFinite(s.lat) && Number.isFinite(s.lng) && !(s.lat === 0 && s.lng === 0)

/**
 * The stories the tour visits, the most outlets first: verified ones, of a subject the tour keeps and not of low
 * seriousness, with an English headline (the story's own, else an English report of it in the day's replay) and a
 * place on the map (where its best-ranked report in the replay is). Two stories at the same place are one stop.
 *
 * `points`: the map's points of the day (every critical, high and verified report first, up to 3,000), each its own
 * report. Nov 26, 2026: the replay keeps the newest 50 reports of each hour, about 1,200 of the day's 26,000 placed
 * ones, and only 2 of the day's 20 top stories had a report among them, so the tour (3 at the least) didn't run and
 * the video fell back to the moments' captions in any language. A story with no report in the replay is placed at its
 * first or lead report when that is among the points (13 of the 20 that day).
 */
export function pickTourStories(
  stories: ReadonlyArray<DayStory>,
  buckets: ReadonlyArray<{ signals: TourSignal[] }>,
  max = TOUR_STORIES_MAX,
  points: ReadonlyArray<TourSignal> = [],
): TourStory[] {
  const reportsOf = new Map<string, TourSignal[]>()
  for (const b of buckets) {
    for (const s of b.signals ?? []) {
      if (!placed(s)) continue
      const k = storyKeyOf(s)
      const list = reportsOf.get(k)
      if (list) list.push(s)
      else reportsOf.set(k, [s])
    }
  }
  const pointById = new Map<string, TourSignal>()
  for (const p of points) if (p?.id && placed(p)) pointById.set(p.id, p)
  const out: TourStory[] = []
  for (const st of [...stories].sort((a, b) => (b.outlets || 0) - (a.outlets || 0))) {
    if (out.length >= max) break
    if (!st?.id || !st.verifiedAt || TOUR_SKIP_CATEGORIES.has(String(st.category ?? '').toLowerCase())) continue
    if (String(st.severity ?? '').toLowerCase() === 'low') continue
    let reports = reportsOf.get(st.id) ?? []
    if (!reports.length) {
      reports = [...new Set([st.id, st.leadId])].flatMap(id => {
        const p = id ? pointById.get(id) : undefined
        return p ? [p] : []
      })
    }
    if (!reports.length) continue
    const place = reports.reduce((a, b) => (rank(b) > rank(a) ? b : a))
    const title = isEnglishHeadline(st.title) ? st.title.trim() : reports.map(r => (r.title ?? '').trim()).find(isEnglishHeadline)
    if (!title) continue
    if (out.some(o => distanceKm(o, place) < 50)) continue
    out.push({ ...st, title: clipTitle(title), lat: place.lat, lng: place.lng, severity: st.severity || place.severity })
  }
  return out
}

/** "103 outlets · 37 countries · verified in 7 min" */
export function trustLine(s: Pick<DayStory, 'outlets' | 'countries' | 'firstSeenAt' | 'verifiedAt'>): string {
  const parts = [`${(s.outlets || 0).toLocaleString('en-US')} outlets`]
  if ((s.countries || 0) >= 2) parts.push(`${s.countries} countries`)
  const a = Date.parse(s.firstSeenAt ?? ''), b = Date.parse(s.verifiedAt ?? '')
  if (Number.isFinite(a) && Number.isFinite(b) && b >= a) {
    const m = (b - a) / 60_000
    if (m < 1.5) parts.push('verified within a minute')
    else if (m < 90) parts.push(`verified in ${Math.round(m)} min`)
    else if (m <= 48 * 60) parts.push(`verified in ${Math.round(m / 60)} h`)
  }
  return parts.join(' · ')
}

/** "CONFLICT · MEXICO": the story's subject and its country's name (from `countryName`, else its code) */
export function storyTag(s: Pick<DayStory, 'category' | 'country'>, countryName?: (code: string) => string | undefined): string {
  const subject = String(s.category ?? '').replace(/_/g, ' ').trim().toUpperCase()
  const code = typeof s.country === 'string' && /^[A-Z]{2}$/.test(s.country) ? s.country : ''
  const name = code ? (countryName?.(code) || code) : ''
  return [subject, name.toUpperCase()].filter(Boolean).join(' · ')
}

/** The tour story on screen at a point of the replay (0 to 1): each story gets an equal share, the first at 0 */
export function tourIndexAt(progress: number, count: number): number {
  if (count <= 0) return -1
  if (!Number.isFinite(progress) || progress <= 0) return 0
  return Math.min(count - 1, Math.floor(progress * count))
}

/** Reports and verified reports on the map by a step (the replay shows every moment up to it) */
export function playCounts(buckets: Array<{ signals: Array<{ status?: string }> }>, index: number): { reports: number; verified: number } {
  let reports = 0
  let verified = 0
  for (let i = 0; i <= Math.min(index, buckets.length - 1); i++) {
    for (const s of buckets[i]?.signals ?? []) {
      reports++
      if (s.status === 'verified') verified++
    }
  }
  return { reports, verified }
}

/**
 * The milestone videos (plan K11; Devon, Nov 5, 2026: "No video at 600,000, only at 750,000 then 1,000,000"): the
 * morning video whose 24 hours crossed one of these report counts opens with it
 */
export const PLAY_MILESTONES: readonly number[] = [750_000, 1_000_000]

/**
 * The milestone the last 24 hours crossed: the largest of PLAY_MILESTONES that the count reached in the day (it
 * was below it 24 hours ago, `total - last24h`, and is at it or past it now); null when none
 */
export function milestoneCrossed(total: number, last24h: number, milestones: readonly number[] = PLAY_MILESTONES): number | null {
  if (!Number.isFinite(total) || !Number.isFinite(last24h) || total <= 0 || last24h < 0) return null
  const before = total - last24h
  const crossed = milestones.filter(m => before < m && m <= total)
  return crossed.length ? Math.max(...crossed) : null
}

/** "FRIDAY, OCTOBER 30" for the day the window ends on (UTC, like the time label) */
export function playDateLabel(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).toUpperCase()
}

/** "Oct 17 · 14:00 UTC" */
export function playTimeLabel(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${month} ${d.getUTCDate()} · ${hh}:${mm} UTC`
}

/**
 * What the morning video shows, for the recorder to save beside it (Nov 11, 2026; Devon: "Ok" to the Dev Room getting
 * the daily video and its post ready every morning): the title card's numbers and the closing card's three
 * most-reported stories, as they were on screen. The page puts it on <html data-play-card>, the recorder writes it
 * next to the video (world-in-60s-<date>.json), and the morning post is written from it, so the post's numbers are
 * the video's.
 */
export interface PlayCard {
  reports: number
  outlets: number
  countries: number
  verified: number
  milestone: number | null
  top: Array<{ title: string; outlets: number; countries: number }>
}

export function playCard(
  day: { reports: number; outlets: number; countries: number; verified: number; milestone?: number | null; preview?: boolean },
  top: ReadonlyArray<{ title: string; outlets: number; countries?: number }>,
): PlayCard {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0)
  return {
    reports: n(day.reports),
    outlets: n(day.outlets),
    countries: n(day.countries),
    verified: n(day.verified),
    // a preview's milestone isn't the day's (the card says PREVIEW)
    milestone: !day.preview && typeof day.milestone === 'number' ? day.milestone : null,
    top: top.slice(0, 3).map(s => ({ title: s.title.trim().slice(0, 200), outlets: n(s.outlets), countries: n(s.countries) })),
  }
}
