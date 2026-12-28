/**
 * The feed file (Dec 5, 2026): news feeds added, changed or taken out without rebuilding or restarting the
 * collector.
 *
 * Devon, Dec 5, 9:43 PM ("ok let's fix this"): on Dec 5 the collector was rebuilt and restarted 13 times, most
 * of them to add or fix news feeds, because the feed list (NEWS_SOURCE_REGISTRY in news-rss.ts) is code.
 * config/feeds/news-feeds.json (in the repo; on the server mounted read-only into the collector at
 * /app/config/feeds, docker-compose.prod.yml) is read when the news poller starts and before every poll cycle
 * (every 30 minutes). Its entries are laid over the built-in list:
 *   - a new id with every field a feed needs: a feed added (read first in its cycle, as every new feed is);
 *   - an id already listed, with only the fields to change (for example "parked" or "feedUrl"; null takes an
 *     optional field away): that feed changed;
 *   - an id with "remove": true: that feed taken out.
 * "note" (why, who asked) and "added" (the day, YYYY-MM-DD, which scripts/outlets/build-outlet-directory.py reads for
 * the feed history) stay in the file. An entry that fails the checks below is left out and named in the
 * status file (scraper_process.feed_file); a file that can't be read keeps the last good one. A change to
 * config/ rebuilds and restarts nothing (scripts/server-deploy.sh 1b), so a feed added there is read within one
 * cycle of its deploy.
 *
 * Dec 25, 2026: the file's "fastLane" ({ "ids": [...] }) names feeds read in the fast lane every 3 minutes on top of
 * its daily choice (fast-lane.ts withPins). The choice ranks feeds by how often they were first on a story over two
 * days, so a new source, with no record yet, can't be chosen; listed here it is read fast from the cycle it joins.
 * Devon, Dec 25, 2:22 AM ET: "Yes", to putting the early-edge chat's new sources on the fast checker as they go live;
 * 1:53 PM: "Yes", to listing too the outlets that brought in the surprise stories the daily gap list scores and aren't
 * in the daily choice.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Category } from '@worldpulse/types'
import type { NewsSource } from './news-rss'

/**
 * Where the collector finds the file: NEWS_FEED_FILE (docker-compose.prod.yml sets the mount's path,
 * /app/config/feeds/news-feeds.json), else the repo's copy beside the source (development and tests)
 */
export function feedFilePath(env: NodeJS.ProcessEnv = process.env): string {
  return env.NEWS_FEED_FILE || path.resolve(__dirname, '../../../../config/feeds/news-feeds.json')
}

/** More entries than this is a mistake, not a sweep: the file is left out whole */
export const MAX_ENTRIES = 3_000

const CATEGORY_LIST = [
  'breaking', 'conflict', 'geopolitics', 'climate', 'health', 'economy', 'technology', 'science', 'elections',
  'culture', 'disaster', 'security', 'sports', 'space', 'other', 'weather', 'finance', 'humanitarian',
  'infrastructure', 'military', 'aviation', 'maritime', 'electronic_warfare', 'politics',
] as const satisfies readonly Category[]
// Every Category is in the list (a new one in @worldpulse/types stops the build here until it is added)
type MissingCategory = Exclude<Category, typeof CATEGORY_LIST[number]>
const ALL_CATEGORIES: [MissingCategory] extends [never] ? true : never = true
void ALL_CATEGORIES
const CATEGORIES: ReadonlySet<string> = new Set(CATEGORY_LIST)

const BIAS_LABELS: ReadonlySet<string> = new Set(['left', 'center-left', 'center', 'center-right', 'right', 'state-media', 'unknown'])

type Check = (v: unknown) => boolean
const text = (max: number): Check => v => typeof v === 'string' && v.trim().length > 0 && v.length <= max
const between = (lo: number, hi: number): Check => v => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const isUrl: Check = v => {
  if (typeof v !== 'string' || !/^https?:\/\//i.test(v) || v.length > 2_000) return false
  try { new URL(v); return true } catch { return false }
}

/** The fields a feed has, each with its check; required ones make a new feed */
const FIELDS: Record<string, { check: Check; required: boolean }> = {
  name:               { check: text(200), required: true },
  feedUrl:            { check: isUrl, required: true },
  category:           { check: v => typeof v === 'string' && CATEGORIES.has(v), required: true },
  biasLabel:          { check: v => typeof v === 'string' && BIAS_LABELS.has(v), required: true },
  reliability:        { check: between(0, 1), required: true },
  countryCode:        { check: v => typeof v === 'string' && /^[A-Z]{2}$/.test(v), required: true },
  defaultLat:         { check: between(-90, 90), required: true },
  defaultLng:         { check: between(-180, 180), required: true },
  defaultLocation:    { check: text(200), required: true },
  extraTags:          { check: v => Array.isArray(v) && v.length <= 30 && v.every(t => typeof t === 'string' && t.length > 0 && t.length <= 60), required: true },
  // two lowercase letters, as every feed in the list (quiet-places-nov10.test.ts)
  language:           { check: v => typeof v === 'string' && /^[a-z]{2}$/.test(v), required: true },
  parked:             { check: text(300), required: false },
  skipLinks:          { check: v => toRegExp(v) !== null, required: false },
  headlinesFromPages: { check: v => v === true, required: false },
  // Dec 7, 2026: a latest-news page read by the headline reader (news-rss.ts, NewsSource.listPage), and its articles' links
  listPage:           { check: v => v === true, required: false },
  listLinks:          { check: v => toRegExp(v) !== null, required: false },
  // Dec 24, 2026: with listPage and listLinks, a front page whose story links carry no day (NewsSource.undatedLinks)
  undatedLinks:       { check: v => v === true, required: false },
  // Dec 24, 2026: a front page that writes each story's day out beside its link (NewsSource.printedDates, dayFirst)
  printedDates:       { check: v => v === true, required: false },
  dayFirst:           { check: v => v === true, required: false },
}
const ID = /^[a-z0-9][a-z0-9-]{1,79}$/
/** In the file only, never in the feed: why (note), the day it was added (added), the outlet's reuse terms in a few words (terms, H-0114), and remove */
const KEPT_IN_FILE: Record<string, Check> = {
  id:     () => true,
  note:   text(1_000),
  added:  v => typeof v === 'string' && /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v),
  terms:  text(500),
  remove: v => typeof v === 'boolean',
}

/** At most this many ids in the file's "fastLane" (Dec 25, 2026) */
export const FAST_LANE_PINS_MAX = 100

/**
 * The file's "fastLane" (pure): { "ids": [...] }, or a plain list of ids. The ids in file order, each once, at most
 * FAST_LANE_PINS_MAX; a value that isn't a feed id is left out and named. Whether each is a feed the lane can read
 * is the lane's own check, each time (fast-lane.ts withPins): an id can be listed before its feed is added.
 */
export function readFastLanePins(doc: unknown): { ids: string[]; problems: string[] } {
  const raw = doc && typeof doc === 'object' ? (doc as { fastLane?: unknown }).fastLane : undefined
  if (raw === undefined || raw === null) return { ids: [], problems: [] }
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? (raw as { ids?: unknown }).ids : undefined
  if (!Array.isArray(list)) return { ids: [], problems: ['fastLane: no "ids" list'] }
  const ids: string[] = [], problems: string[] = []
  for (const [n, v] of list.entries()) {
    if (typeof v !== 'string' || !ID.test(v)) { problems.push(`fastLane: entry ${n + 1} is not a feed id`); continue }
    if (ids.includes(v)) continue
    if (ids.length >= FAST_LANE_PINS_MAX) { problems.push(`fastLane: more than ${FAST_LANE_PINS_MAX} ids (the rest left out)`); break }
    ids.push(v)
  }
  return { ids, problems }
}

/** "pattern" or "/pattern/flags" as a RegExp; null if it isn't one */
export function toRegExp(v: unknown): RegExp | null {
  if (typeof v !== 'string' || v.length === 0 || v.length > 500) return null
  const m = /^\/(.+)\/([dgimsuy]*)$/.exec(v)
  try { return m ? new RegExp(m[1]!, m[2]) : new RegExp(v) } catch { return null }
}

export interface FeedFileMerge {
  list:     NewsSource[]
  added:    string[]
  changed:  string[]
  removed:  string[]
  /** "<id or entry n>: <what>", fixed phrases only */
  problems: string[]
}

/** The built-in list with the file's entries laid over it (built-in order, the added feeds after, in file order) */
export function mergeFeedFile(builtIn: readonly NewsSource[], entries: readonly unknown[]): FeedFileMerge {
  const byId = new Map<string, NewsSource>(builtIn.map(s => [s.id, s]))
  const known = new Set(byId.keys())
  const added: NewsSource[] = []
  const changed: string[] = [], removed: string[] = [], problems: string[] = []
  const seen = new Set<string>()

  entries.forEach((entry, n) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) { problems.push(`entry ${n + 1}: not an entry`); return }
    const e = entry as Record<string, unknown>
    const id = typeof e.id === 'string' ? e.id : ''
    if (!ID.test(id)) { problems.push(`entry ${n + 1}: no id`); return }
    if (seen.has(id)) { problems.push(`${id}: listed twice (the first kept)`); return }
    seen.add(id)

    if (e.remove === true) {
      if (byId.delete(id)) removed.push(id)
      else problems.push(`${id}: remove, but no such feed`)
      return
    }

    const unknown = Object.keys(e).filter(k => !(k in KEPT_IN_FILE) && !(k in FIELDS))
    if (unknown.length > 0) { problems.push(`${id}: unknown fields: ${unknown.slice(0, 5).join(', ')}`); return }
    const bad = [
      ...Object.keys(KEPT_IN_FILE).filter(k => k in e && !KEPT_IN_FILE[k]!(e[k])),
      ...Object.keys(FIELDS).filter(k => k in e && !(e[k] === null && !FIELDS[k]!.required) && !FIELDS[k]!.check(e[k])),
    ]
    if (bad.length > 0) { problems.push(`${id}: not valid: ${bad.join(', ')}`); return }

    const fields: Record<string, unknown> = {}
    const cleared: string[] = []
    for (const k of Object.keys(FIELDS)) {
      if (!(k in e)) continue
      if (e[k] === null) { cleared.push(k); continue }
      fields[k] = k === 'skipLinks' || k === 'listLinks' ? toRegExp(e[k]) : k === 'extraTags' ? [...(e[k] as string[])] : e[k]
    }

    const current = byId.get(id)
    if (current) {
      if (Object.keys(fields).length === 0 && cleared.length === 0) { problems.push(`${id}: nothing to change`); return }
      const next: Record<string, unknown> = { ...current, ...fields }
      for (const k of cleared) delete next[k]
      byId.set(id, next as unknown as NewsSource)
      changed.push(id)
      return
    }
    if (known.has(id)) { problems.push(`${id}: removed above, so not added`); return }
    const missing = Object.keys(FIELDS).filter(k => FIELDS[k]!.required && !(k in fields))
    if (missing.length > 0) { problems.push(`${id}: a new feed needs: ${missing.join(', ')}`); return }
    const feed = { id, ...fields } as unknown as NewsSource
    added.push(feed)
  })

  const list = [...byId.values(), ...added]
  return { list, added: added.map(s => s.id), changed, removed, problems }
}

export interface FeedFileState {
  path:     string
  /** When the file was last looked at, and the first 12 characters of its sha256 as last applied */
  readAt:   string | null
  sha:      string | null
  entries:  number
  added:    string[]
  changed:  string[]
  removed:  string[]
  problems: string[]
  /** Why the file as it is now isn't applied (the last good one is): not JSON, no "feeds" list, too many entries */
  error:    string | null
  /** Feeds in the list after it */
  total:    number
  /** The file's "fastLane" ids (Dec 25, 2026; readFastLanePins) */
  fastLane: string[]
}

export interface FeedListChange {
  changed: boolean
  /** Feeds that are in the list now and weren't before, and the ids that left it */
  added:   NewsSource[]
  removed: string[]
  /** Feeds in the list before and after whose fields differ now (a fixed address, parked or not): tried again at once */
  edited:  string[]
}

/** A feed's fields in a fixed order, its RegExp as "/source/flags": two feeds the same compare equal */
function canon(s: NewsSource): string {
  const r = s as unknown as Record<string, unknown>
  return JSON.stringify(Object.keys(r).sort().map(k => [k, r[k]]),
    (_k, v: unknown) => v instanceof RegExp ? `/${v.source}/${v.flags}` : v)
}

/**
 * The feed file over a live registry: refresh() reads the file and, when it differs from the one last applied,
 * rewrites the registry in place (every module that imported it sees the new list) and tells the listeners.
 */
export function createFeedFile(registry: NewsSource[], file: string, now: () => Date = () => new Date()) {
  const builtIn = registry.slice()
  let appliedSha: string | null = null
  const listeners: Array<(change: FeedListChange) => void> = []
  const state: FeedFileState = {
    path: file, readAt: null, sha: null, entries: 0, added: [], changed: [], removed: [], problems: [], error: null,
    total: registry.length, fastLane: [],
  }

  function setList(list: NewsSource[]): FeedListChange {
    const before = new Map(registry.map(s => [s.id, canon(s)]))
    registry.splice(0, registry.length, ...list)
    const after = new Set(registry.map(s => s.id))
    const change: FeedListChange = {
      changed: true,
      added:   registry.filter(s => !before.has(s.id)),
      removed: [...before.keys()].filter(id => !after.has(id)),
      edited:  registry.filter(s => before.has(s.id) && before.get(s.id) !== canon(s)).map(s => s.id),
    }
    state.total = registry.length
    for (const fn of listeners) { try { fn(change) } catch { /* a listener's failure isn't the file's */ } }
    return change
  }

  function refresh(): FeedListChange {
    const unchanged: FeedListChange = { changed: false, added: [], removed: [], edited: [] }
    state.readAt = now().toISOString()
    let raw: string
    try {
      raw = readFileSync(file, 'utf8')
    } catch {
      // No file: the built-in list (and back to it if a file had been applied)
      state.error = null
      if (appliedSha === null) return unchanged
      appliedSha = null
      Object.assign(state, { sha: null, entries: 0, added: [], changed: [], removed: [], problems: [], fastLane: [] })
      return setList(builtIn.slice())
    }
    const sha = createHash('sha256').update(raw).digest('hex').slice(0, 12)
    if (sha === appliedSha) return unchanged

    let doc: unknown
    try { doc = JSON.parse(raw) } catch { state.error = 'not valid JSON (the last good file is kept)'; return unchanged }
    const entries = doc && typeof doc === 'object' ? (doc as { feeds?: unknown }).feeds : undefined
    if (!Array.isArray(entries)) { state.error = 'no "feeds" list (the last good file is kept)'; return unchanged }
    if (entries.length > MAX_ENTRIES) { state.error = `more than ${MAX_ENTRIES} entries (the last good file is kept)`; return unchanged }

    const merged = mergeFeedFile(builtIn, entries)
    const pins = readFastLanePins(doc)
    appliedSha = sha
    Object.assign(state, {
      sha, entries: entries.length, added: merged.added, changed: merged.changed, removed: merged.removed,
      problems: [...merged.problems, ...pins.problems], error: null, fastLane: pins.ids,
    })
    return setList(merged.list)
  }

  return {
    refresh,
    onChange(fn: (change: FeedListChange) => void): void { listeners.push(fn) },
    /** For the status file: counts, with at most a few ids and problems */
    summary(): Record<string, unknown> {
      return {
        at: state.readAt, sha: state.sha, entries: state.entries, total: state.total,
        added: state.added.length, changed: state.changed.length, removed: state.removed.length,
        problems: state.problems.length, ...(state.problems.length ? { problem_list: state.problems.slice(0, 5) } : {}),
        ...(state.error ? { error: state.error } : {}),
        ...(state.fastLane.length ? { fast_lane: state.fastLane.length } : {}),
      }
    },
    state: (): FeedFileState => ({ ...state }),
    /** The file's "fastLane" ids, as last applied (Dec 25, 2026) */
    fastLanePins: (): readonly string[] => state.fastLane,
    /** The list as built, before the file */
    builtIn: (): readonly NewsSource[] => builtIn,
  }
}

export type FeedFile = ReturnType<typeof createFeedFile>
