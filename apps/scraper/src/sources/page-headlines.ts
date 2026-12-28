/**
 * The headline reader (Dec 5, 2026; Devon, about 3:45 PM: "Both", the headline reader and China's desks abroad counted
 * as China; 3:55 PM: "Let them in"). People's Daily and Guangming Daily publish no feed the reader can use: their
 * feeds stopped years ago, but each channel keeps a sitemap of its newest article addresses, without headlines. For a
 * feed marked headlinesFromPages, the reader takes the newest few addresses it hasn't read, fetches each article's
 * page and reads its headline, summary and time there (news-rss.ts, readFromPages). From Dec 7, 2026 (Devon, 12:37 PM
 * ET: "Add all of the China ministries sources ... upgrade what you need to to gain access here") a feed also marked
 * listPage is a site's own latest-news page, for sites with neither a feed nor a sitemap (parseListPage). This file
 * holds the parts that need no network: the sitemap, the list, the page, and the pause between two requests to one
 * website.
 */
import { decodeEntities } from '../pipeline/text'
import { utcFromLocal } from './feed-dates'

/** An article address from a sitemap, with its date when the sitemap or the address gives one ('' when neither does) */
export interface PageLink {
  link:    string
  pubDate: string
  /** A latest-news page's link: the article's own day (from its address or the list's text), '2026-12-07' */
  day?:    string
}

/**
 * Pages read per read of a headline sitemap, and per feed a day (UTC). People's Daily's provincial channels publish 10
 * to 80 stories a day each (measured Dec 5), all of them state media: twenty-one of them, uncapped, could bring 600 a
 * day. Each is read about every 40 minutes (www.people.cn's two minutes per request, 21 channels), so 3 a read would
 * read every story of a channel of up to about 100 a day, and 30 a day keeps the busiest from flooding China's mix.
 * The day's count is kept in the process: a restart (a deploy) starts it again.
 */
export const PAGES_PER_READ = 3
export const PAGES_PER_DAY = 30

const pagesToday = new Map<string, { day: string; n: number }>()

/** How many more pages a feed may read today (UTC) */
export function pagesLeftToday(sourceId: string, now: number = Date.now()): number {
  const day = new Date(now).toISOString().slice(0, 10)
  const today = pagesToday.get(sourceId)
  return PAGES_PER_DAY - (today && today.day === day ? today.n : 0)
}

/** Count a page read against the feed's day */
export function notePageRead(sourceId: string, now: number = Date.now()): void {
  const day = new Date(now).toISOString().slice(0, 10)
  const today = pagesToday.get(sourceId)
  pagesToday.set(sourceId, { day, n: (today && today.day === day ? today.n : 0) + 1 })
}

/** For tests: forget every feed's day */
export function resetPagesToday(): void {
  pagesToday.clear()
}

/**
 * The pause between two requests to one website. www.people.cn, where People's Daily keeps its sitemaps, asks for
 * two minutes (robots.txt, Crawl-delay: 120); the article pages' websites name none (no robots.txt), nor does
 * Guangming's (it allows every reader), and are given 5 seconds.
 */
export const HOST_GAPS_MS = new Map<string, number>([['www.people.cn', 120_000]])
export const DEFAULT_HOST_GAP_MS = 5_000

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

export function hostGapMs(url: string): number {
  return HOST_GAPS_MS.get(hostOf(url)) ?? DEFAULT_HOST_GAP_MS
}

const nextTurn = new Map<string, number>()

/**
 * Take the next turn at a website and say how long to wait for it: requests to one host are spaced hostGapMs apart,
 * in the order they ask, across every feed of the process (twenty People's Daily channels share www.people.cn).
 * The slot is taken at once, so a later caller waits behind it.
 */
export function takeTurn(url: string, now: number = Date.now()): number {
  const host = hostOf(url)
  const at = Math.max(now, nextTurn.get(host) ?? 0)
  nextTurn.set(host, at + hostGapMs(url))
  return at - now
}

/** Wait for one's turn at a website (takeTurn). The timer doesn't keep the process from stopping. */
export async function hostTurn(url: string): Promise<void> {
  const wait = takeTurn(url)
  if (wait > 0) await new Promise<void>(resolve => { setTimeout(resolve, wait).unref?.() })
}

/** For tests: forget every host's turn */
export function resetHostTurns(): void {
  nextTurn.clear()
}

/**
 * The day an article address carries, as written there (the outlet's own day): People's Daily's /n1/2026/1205/ (a
 * day as month and day together), Guangming's /2026-12/05/, or /2026/12/05/. '2026-12-05', or '' when it carries none.
 */
export function pageLinkDate(link: string): string {
  const path = (link || '').replace(/^https?:\/\/[^/]+/i, '')
  const m = /\/n\d?\/(20\d{2})\/(\d{2})(\d{2})\//.exec(path)
    ?? /\/(20\d{2})-(\d{2})\/(\d{2})\//.exec(path)
    ?? /\/(20\d{2})\/(\d{2})\/(\d{2})\//.exec(path)
    // Dec 7, 2026 (the list reader): the government sites' .../202612/t20261207_12074540.shtml, China Daily's
    // /202612/07/, Xinhua's, Qiushi's and the energy administration's /20261207/, Caixin's /2026-12-07/, the foreign
    // exchange administration's /2026/1111/ and the Hanweb sites' /art/2026/12/4/ (a day of one digit)
    ?? /\/t(20\d{2})(\d{2})(\d{2})_\d+/.exec(path)
    ?? /\/(20\d{2})(\d{2})\/(\d{2})\//.exec(path)
    ?? /\/(20\d{2})(\d{2})(\d{2})\//.exec(path)
    ?? /\/(20\d{2})-(\d{2})-(\d{2})\//.exec(path)
    ?? /\/(20\d{2})\/(\d{2})(\d{2})\//.exec(path)
    ?? /\/(20\d{2})\/(\d{1,2})\/(\d{1,2})\//.exec(path)
  if (!m) return ''
  return validDay(Number(m[1]), Number(m[2]), Number(m[3]))
}

/** '2026-12-04' for a real day, '' for none (a 13th month, a 32nd day) */
function validDay(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month - 1, day, 12))
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return ''
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** A day written in a list's text: "2026-12-07", "2026/12/7", "2026.12.07", "2026年12月7日"; '' when none */
export function textDay(text: string): string {
  const m = /(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?!\d)/.exec(text || '')
  return m ? validDay(Number(m[1]), Number(m[2]), Number(m[3])) : ''
}

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, janvier: 1, janv: 1, february: 2, feb: 2, février: 2, fevrier: 2, févr: 2, march: 3, mar: 3, mars: 3,
  april: 4, apr: 4, avril: 4, avr: 4, may: 5, mai: 5, june: 6, jun: 6, juin: 6, july: 7, jul: 7, juillet: 7, juil: 7,
  august: 8, aug: 8, août: 8, aout: 8, september: 9, sep: 9, sept: 9, septembre: 9, october: 10, oct: 10, octobre: 10,
  november: 11, nov: 11, novembre: 11, december: 12, dec: 12, décembre: 12, decembre: 12, déc: 12,
  // Spanish and Portuguese (Dec 25, 2026: Guatemala, Honduras, Cuba, Mozambique), full and short
  enero: 1, ene: 1, janeiro: 1, febrero: 2, fevereiro: 2, fev: 2, marzo: 3, março: 3, marco: 3, abril: 4, abr: 4,
  mayo: 5, maio: 5, junio: 6, junho: 6, julio: 7, julho: 7, agosto: 8, ago: 8, septiembre: 9, setiembre: 9,
  setembro: 9, set: 9, octubre: 10, outubro: 10, out: 10, noviembre: 11, novembro: 11, diciembre: 12, dic: 12,
  dezembro: 12, dez: 12,
}

/**
 * A day written out beside a front page's link (printedDates, Dec 24, 2026): "December 20, 2026" (Sierra Leone Press,
 * Sudan News Gazette), "23 December 2026" (The Organiser), "18 décembre 2026", and with dayFirst, "17/12/2026" (Critique
 * Echo), which is read day first only for a feed marked so: "05/06/2026" is May 6 in some countries and June 5 in
 * others. Spanish and Portuguese too (Dec 25, 2026): "24 de diciembre de 2026", "24 de dezembro de 2026",
 * "diciembre 24, 2026", "24 dic. 2026". '' when there is none.
 */
export function printedDay(text: string, opts: { dayFirst?: boolean } = {}): string {
  const t = (text || '').toLowerCase()
  let m = /\b(\d{1,2})\s+de\s+([a-zéûç]{3,10})\.?,?\s+(?:de\s+|del\s+)?(20\d{2})\b/.exec(t)
  if (m && MONTHS[m[2]!]) return validDay(Number(m[3]), MONTHS[m[2]!]!, Number(m[1]))
  m = /\b([a-zéûç]{3,10})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:de\s+)?(20\d{2})\b/.exec(t)
  if (m && MONTHS[m[1]!]) return validDay(Number(m[3]), MONTHS[m[1]!]!, Number(m[2]))
  m = /\b(\d{1,2})(?:er|st|nd|rd|th)?\s+([a-zéûç]{3,10})\.?,?\s+(20\d{2})\b/.exec(t)
  if (m && MONTHS[m[2]!]) return validDay(Number(m[3]), MONTHS[m[2]!]!, Number(m[1]))
  if (opts.dayFirst) {
    m = /(?<!\d)(\d{1,2})[/.](\d{1,2})[/.](20\d{2})(?!\d)/.exec(t)
    if (m) return validDay(Number(m[3]), Number(m[2]), Number(m[1]))
  }
  return ''
}

/**
 * The first time stamp in a stretch of a page's markup, a datetime attribute ('<time
 * datetime="2026-12-12T06:52:21.000Z">10h ago</time>'), for lists that write their days only there (NBC PNG's front
 * page, Dec 12, 2026): its day as written, and its time when it carries its zone (Z or an offset), else ''. Both ''
 * when there is none.
 */
export function markupStamp(html: string): { day: string; time: string } {
  const m = /\bdatetime\s*=\s*["']?\s*((20\d{2})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2}))?)(?!\d)/i.exec(html || '')
  if (!m) return { day: '', time: '' }
  const day = validDay(Number(m[2]), Number(m[3]), Number(m[4]))
  const t = day && m[7] ? Date.parse(m[1]!.replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : NaN
  return { day, time: Number.isFinite(t) ? new Date(t).toISOString() : '' }
}

/** That day as a time: noon UTC, never later than now; '' when the address carries no day */
export function pageLinkDay(link: string, now: number = Date.now()): string {
  const day = pageLinkDate(link)
  return day ? new Date(Math.min(Date.parse(`${day}T12:00:00.000Z`), now)).toISOString() : ''
}

/**
 * A plain sitemap's article addresses, in its own order (both sites list the newest first), each dated by its
 * <lastmod> when that gives a time (Guangming's: "2026-12-05T21:39:25+08:00"), else by the day in its address.
 * People's Daily's <lastmod> is the day the sitemap was made, the same for all its 100 addresses, so a <lastmod>
 * without a time is passed over. Duplicate addresses are read once.
 */
export function parsePlainSitemap(xml: string, now: number = Date.now()): PageLink[] {
  const links: PageLink[] = []
  const seen = new Set<string>()
  const unwrap = (s: string) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').trim()
  for (const m of xml.matchAll(/<url[\s>]([\s\S]*?)<\/url>/gi)) {
    const block = m[1]!
    const loc = /<loc[^>]*>([\s\S]*?)<\/loc>/i.exec(block)
    const link = loc ? unwrap(loc[1]!).replace(/&amp;/g, '&') : ''
    if (!/^https?:\/\//i.test(link) || seen.has(link)) continue
    seen.add(link)
    const lastmod = unwrap(/<lastmod[^>]*>([\s\S]*?)<\/lastmod>/i.exec(block)?.[1] ?? '')
    const timed = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(lastmod) && !Number.isNaN(Date.parse(lastmod))
    const t = timed ? Math.min(Date.parse(lastmod), now) : NaN
    links.push({ link, pubDate: Number.isFinite(t) ? new Date(t).toISOString() : pageLinkDay(link, now) })
  }
  return links
}

/**
 * A site's own latest-news page (the list reader, Dec 7, 2026; Devon, 12:37 PM ET: "Add all of the China ministries
 * sources ... upgrade what you need to to gain access here"). China's ministries publish no feed or sitemap, only a page
 * listing their newest items, newest first, each a link whose address carries its day (the foreign ministry's
 * .../jzhsl_673025/202612/t20261207_12074540.shtml) or whose line in the list does (the defence ministry's English site:
 * "China-Cambodia joint exercise ... 2026-12-07"). The articles are the page's links on its own website (with or
 * without www.; with a pattern, any host of the site) that lie under the list's own folder, which leaves out the menus' and sidebars' links to other
 * sections; `pattern` (a feed's listLinks) chooses them instead where a site keeps its articles elsewhere (China
 * Daily's list at /china, its articles at /a/202612/07/). Each is dated by the day in its address, else by the first
 * day written in its own line of the list (its text and what follows it, up to the next link or the end of the line),
 * else by a time stamp in that line's markup (markupStamp); a link with none is left out. pubDate is that day's noon
 * UTC (the stamp's own time when it gives one), never later than now; newest first, once each.
 */
/**
 * Links a front page may give without a day (undatedLinks, Dec 24, 2026), read in the page's own order: a front page lists
 * its newest stories first, and the reader opens at most PAGES_PER_READ of them a read (PAGES_PER_DAY a day)
 */
export const UNDATED_LINKS_MAX = 20

export function parseListPage(html: string, pageUrl: string, pattern?: RegExp, now: number = Date.now(), opts: { undated?: boolean; printed?: boolean; dayFirst?: boolean } = {}): PageLink[] {
  let base: URL
  try { base = new URL(pageUrl) } catch { return [] }
  const site = base.hostname.toLowerCase().replace(/^www\./, '')
  const folder = base.pathname.slice(0, base.pathname.lastIndexOf('/') + 1)
  const page = html || ''
  // href in double or single quotes, or none (the cyberspace administration's href=//www.cac.gov.cn/2026-12/04/c_1.htm)
  const anchors = [...page.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))[^>]*>([\s\S]*?)<\/a>/gi)]
  const found: Array<PageLink & { day: string; n: number }> = []
  const undated: PageLink[] = []
  const seen = new Set<string>()
  anchors.forEach((m, k) => {
    const href = decodeEntities((m[1] ?? m[2] ?? m[3] ?? '').trim())
    if (!href || /^(?:javascript|mailto|tel):/i.test(href) || href.startsWith('#')) return
    let url: URL
    try { url = new URL(href, base) } catch { return }
    // Its own website (with or without www.); with a pattern, any of the site's hosts (21jingji's list at
    // www.21jingji.com, its articles at m.21jingji.com)
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    if (!/^https?:$/.test(url.protocol) || (host !== site && !(pattern && host.endsWith(`.${site}`)))) return
    url.hash = ''
    const link = url.toString()
    if (seen.has(link)) return
    if (pattern ? !pattern.test(link) : !url.pathname.startsWith(folder) || url.pathname === base.pathname) return
    let day = pageLinkDate(link)
    let time = ''
    if (!day) {
      // Its line: the link's text and what follows it, to the next link or the line's end, 300 characters at most
      const from = m.index! + m[0].length
      const next = anchors[k + 1]?.index ?? page.length
      const rest = page.slice(from, Math.min(next, from + 300)).split(/<\/(?:li|tr|dd|p)>/i)[0]!
      day = textDay(plain(`${m[4] ?? ''} ${rest}`))
      if (!day && opts.printed) day = printedDay(plain(`${m[4] ?? ''} ${rest}`), { dayFirst: opts.dayFirst === true })
      // Else a time stamp in its markup before the next link (2,000 characters at most): NBC PNG's picture link,
      // then <time datetime="2026-12-12T06:52:21.000Z">10h ago</time>, then the headline's link (Dec 12, 2026)
      if (!day) ({ day, time } = markupStamp(page.slice(from, Math.min(next, from + 2000)).split(/<\/(?:li|tr|dd|p|article)>/i)[0]!))
    }
    if (!day) {
      // Undated (Dec 24, 2026; Devon, 11:00 PM ET: "Start on making this change to the reader as soon as possible to unlock
      // more options"): a site whose front page links its stories without a day anywhere the list reader can see (Journal
      // de Bangui's /la-centrafrique-mise-sur-la-transformation-locale-du-bois/), only with a feed's own listLinks, so menus
      // and sidebars stay out. The story's time comes from its own page (articleTime); a page without one is passed over.
      if (!opts.undated || !pattern || undated.length >= UNDATED_LINKS_MAX) return
      seen.add(link)
      undated.push({ link, pubDate: '', day: '' })
      return
    }
    seen.add(link)
    // That day's noon UTC, or the stamp's own time when it gives one
    const t = time ? Date.parse(time) : Date.parse(`${day}T12:00:00.000Z`)
    found.push({ link, pubDate: new Date(Math.min(t, now)).toISOString(), day, n: found.length })
  })
  return [...found
    .sort((a, b) => (a.day === b.day ? a.n - b.n : a.day < b.day ? 1 : -1))
    .map(({ link, pubDate, day }) => ({ link, pubDate, day })), ...undated]
}

/**
 * An article page's own publishing time, as most news sites mark it (Dec 24, 2026, for undated front-page links): the
 * article:published_time or og:published_time meta tag, a JSON-LD "datePublished", or the first <time datetime>.
 * Only a value with a time and a time zone (or Z) counts, so the day is never guessed in the wrong zone; '' when none.
 */
export function articleTime(html: string, now: number = Date.now()): string {
  const meta = pageMeta(html)
  const candidates = [
    meta.get('article:published_time'), meta.get('og:published_time'), meta.get('og:article:published_time'),
    meta.get('datepublished'), meta.get('dc.date.issued'),
    /"datePublished"\s*:\s*"([^"]+)"/i.exec(html)?.[1],
    /<time\b[^>]*\bdatetime\s*=\s*["']([^"']+)["']/i.exec(html)?.[1],
  ]
  for (const raw of candidates) {
    const v = (raw ?? '').trim()
    if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(v)) continue
    const t = Date.parse(v.replace(' ', 'T'))
    if (Number.isFinite(t)) return new Date(Math.min(t, now)).toISOString()
  }
  return ''
}

/** What an article page gives: its headline ('' when it has none), its summary and its time ('' when not found) */
export interface PageStory {
  title:       string
  description: string
  published:   string
}

/** The <meta> tags' content by name or property, lower-cased ("og:title", "description", "publishdate") */
export function pageMeta(html: string): Map<string, string> {
  const meta = new Map<string, string>()
  for (const m of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const attrs = new Map<string, string>()
    for (const a of m[1]!.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs.set(a[1]!.toLowerCase(), a[2] ?? a[3] ?? '')
    const key = (attrs.get('property') || attrs.get('name') || '').toLowerCase()
    const content = attrs.get('content')
    if (key && content !== undefined && !meta.has(key)) meta.set(key, content)
  }
  return meta
}

/**
 * Names of the websites themselves, and the titles of a picture or video page that name no story ("图片报道", a
 * picture report: People's Daily's Inner Mongolia channel, Dec 5): a "headline" that is only one of these is none
 */
const SITE_NAMES = /^(?:人民网|人民网\s*-\s*.*|光明网|光明日报|people'?s daily(?: online)?|guangming(?: online| daily)?|图片报道|图片新闻|新闻图片|组图|高清组图|图集|视频|视频新闻|快讯)$/i

/**
 * A title's tail that names a website or a section of one ("光明网", "人民网", "国际频道", "AP News", "China Daily"),
 * or, from Dec 7 (the list reader), a government body that runs the site ("中华人民共和国外交部", "国家统计局",
 * "国务院台湾事务办公室", "中国政府网")
 */
const SITE_TAIL = /网$|频道$|日报$|在线$|新闻$|\b(?:online|news|daily|times)$|\.c(?:om|n)$|(?:部|局|署|院|委员会|办公室|政府|中心|门户网站)$/i

/**
 * A page title without its website's name: People's Daily's "headline--时政--人民网" (a section and the site after
 * double hyphens), Guangming's "headline_光明网" and "headline | Site" (a short tail naming a website, after an
 * underscore or a bar, twice at most), and from Dec 7 "headline - 21经济网" (after a hyphen or dash with spaces round
 * it), SASAC's "headline－国务院国有资产监督管理委员会" (after a full-width hyphen), Xinhua's "headline-新华网" and
 * Dazhong's "headline_时政新闻" (a section's name). A tail that names no website is kept ("独家｜headline" is a headline), and so is a hyphen without spaces, or one
 * whose tail names no website ("Ceasefire talks resume - day two"): it is part of the headline.
 */
export function withoutTitleSuffix(title: string): string {
  let t = title.replace(/\s+/g, ' ').trim()
  const dashes = t.indexOf('--')
  if (dashes > 0) t = t.slice(0, dashes).trim()
  for (let k = 0; k < 2; k++) {
    const m = /^(.+)\s*(?:[_|｜－]|\s[-–—]\s|-)\s*([^_|｜－]{1,16})$/.exec(t)
    if (!m || !SITE_TAIL.test(m[2]!.trim())) break
    t = m[1]!.trim()
  }
  return t
}

/**
 * A headline without a tail that is the page's own site name (og:site_name), after a spaced hyphen or dash, a bar or an
 * underscore: NBC PNG's og:title "Connect PNG budget slashed - NBC PNG" (Dec 12, 2026). Kept whole when that would
 * leave fewer than 4 characters.
 */
export function withoutSiteName(title: string, siteName: string): string {
  if (!siteName || siteName.length < 2) return title
  const name = siteName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const t = title.replace(new RegExp(`(?:\\s[-–—]|\\s*[|｜_])\\s*${name}\\s*$`, 'i'), '').trim()
  return t.length >= 4 ? t : title
}

function plain(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

/**
 * The page's times written as "2026年12月05日09:37", "2026-12-05 21:39" or (from Dec 7, the statistics bureau's)
 * "2026/12/04 09:30", in their order on the page
 */
const PAGE_TIMES = /(20\d{2})(?:年|-|\/)(\d{1,2})(?:月|-|\/)(\d{1,2})日?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/g

const pad2 = (n: number) => String(n).padStart(2, '0')

/** The day a date tag gives ("2026-12-06 12:36:00", "2026/12/04 09:30", "2026-12-07"), as '2026-12-06'; '' if none */
function tagDay(v: string): string {
  const m = /^\s*(20\d{2})[-/](\d{1,2})[-/](\d{1,2})/.exec(v)
  return m ? `${m[1]}-${pad2(Number(m[2]))}-${pad2(Number(m[3]))}` : ''
}

/**
 * An article page's headline, summary and time (the headline reader). The headline is the page's og:title, else (from
 * Dec 7, the list reader) the ArticleTitle tag China's government sites write, else its <title> without the website's
 * name, else its first <h1>, passing over any that is only the site's own name; the summary its og:description or description, unless that is the headline again or
 * shorter than 10 characters (a section's name: "水利要闻", the water ministry's "water news"). The time is the first
 * one written on the page that falls on the article's day (`day`, '2026-12-05', from its address, else the page's
 * publishdate or PubDate tag), read in the outlet's time zone; else the government sites' PubDate tag's own time when
 * it falls within a day of the article's (the statistics bureau's release of Dec 4, 9:30 AM, at an address of Dec 3);
 * '' when neither (the address's day is used instead).
 */
export function pageHeadline(html: string, opts: { day?: string; timeZone?: string } = {}): PageStory {
  const meta = pageMeta(html)
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ''
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? ''
  // A title that is only the site's own name (og:site_name, or the SiteName tag of China's government sites: the Taiwan
  // Affairs Office's <title> is its name, its headline the page's <h1>) is none
  const siteName = plain(meta.get('og:site_name') || meta.get('sitename') || '')
  let title = ''
  for (const raw of [plain(meta.get('og:title') ?? ''), plain(meta.get('articletitle') ?? ''), withoutTitleSuffix(plain(titleTag)), plain(h1)]) {
    const t = withoutSiteName(raw, siteName)
    if (t.length >= 4 && !SITE_NAMES.test(t) && t !== siteName) { title = t; break }
  }
  const summary = plain(meta.get('og:description') || meta.get('description') || '')
  const description = summary === title || summary.length < 10 ? '' : summary

  // The article's day: its address's, else the page's own publishdate or PubDate
  const pubDate = (meta.get('pubdate') ?? '').trim()
  const day = (opts.day || '').slice(0, 10) || (/^\d{4}-\d{2}-\d{2}/.exec(meta.get('publishdate') ?? '')?.[0] ?? '') || tagDay(pubDate)
  let published = ''
  if (day && opts.timeZone) {
    for (const m of html.matchAll(PAGE_TIMES)) {
      const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(Number) as [number, number, number, number, number, number]
      if (`${y}-${pad2(mo)}-${pad2(d)}` !== day || h > 23 || mi > 59) continue
      const t = utcFromLocal(y, mo, d, h, mi, s, opts.timeZone)
      if (Number.isFinite(t)) { published = new Date(t).toISOString(); break }
    }
  }
  if (!published && opts.timeZone) {
    const m = /^(20\d{2})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(pubDate)
    if (m) {
      const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(Number) as [number, number, number, number, number, number]
      const t = h <= 23 && mi <= 59 ? utcFromLocal(y, mo, d, h, mi, s, opts.timeZone) : NaN
      const near = !day || Math.abs(t - Date.parse(`${day}T12:00:00.000Z`)) <= 36 * 3_600_000
      if (Number.isFinite(t) && near) published = new Date(t).toISOString()
    }
  }
  return { title, description, published }
}
