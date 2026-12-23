/**
 * Clean text from feeds before it becomes a signal. Feeds send HTML codes
 * ("&#x27;", "&#8211;", "&amp;") in titles and summaries, and some send
 * "&amp;" inside links; on Oct 11, 2026 about 5% of the day's headlines
 * showed codes ("Goebbels isn&#x27;t applauding…", "Who Are You, Naim
 * Qassem? &#8211; Analysis") and GDACS links didn't open.
 */

/**
 * HTML's names for the Latin-1 characters, U+00A0 to U+00FF in order; Aktuelno (Montenegro) wrote
 * "na&scaron;oj" and LSM and the Maldives' finance ministry "&nbsp;" and "&amp;" inside their
 * already-encoded summaries (Oct 31, 2026), so more names are decoded than the first few
 */
const LATIN_1_NAMES = ('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn ' +
  'sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde ' +
  'Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde ' +
  'Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil ' +
  'egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave ' +
  'uacute ucirc uuml yacute thorn yuml').split(' ')

const NAMED_CODES: Record<string, number> = {
  ...Object.fromEntries(LATIN_1_NAMES.map((name, i) => [name, 0xa0 + i])),
  amp: 38, quot: 34, apos: 39, nbsp: 32, gt: 62, lt: 60,
  rsquo: 0x2019, lsquo: 0x2018, rdquo: 0x201d, ldquo: 0x201c, ndash: 0x2013, mdash: 0x2014, hellip: 0x2026,
  sbquo: 0x201a, bdquo: 0x201e, lsaquo: 0x2039, rsaquo: 0x203a, bull: 0x2022, euro: 0x20ac, trade: 0x2122,
  dagger: 0x2020, Dagger: 0x2021, permil: 0x2030, prime: 0x2032, Prime: 0x2033, ensp: 32, emsp: 32, thinsp: 32,
  OElig: 0x152, oelig: 0x153, Yuml: 0x178, fnof: 0x192, circ: 0x2c6, tilde: 0x2dc,
  // the South Slavic letters (Montenegro, Serbia, Croatia, Bosnia, Slovenia)
  Scaron: 0x160, scaron: 0x161, Zcaron: 0x17d, zcaron: 0x17e, Ccaron: 0x10c, ccaron: 0x10d,
  Cacute: 0x106, cacute: 0x107, Dstrok: 0x110, dstrok: 0x111,
}

/**
 * HTML codes as characters. ">" is decoded ("MMI&gt;=VII" in GDACS titles):
 * on its own it can't start markup. "<" stays encoded when a letter, "/", "!"
 * or "?" follows it, so decoded text can never become a tag. A name is looked
 * up as written ("&Scaron;" is "Š"), then in lower case.
 */
export function decodeEntities(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*));/gi, (whole: string, hex: string | undefined, dec: string | undefined, name: string | undefined, offset: number, full: string) => {
    const code = hex ? parseInt(hex, 16) : dec ? parseInt(dec, 10) : NAMED_CODES[String(name)] ?? NAMED_CODES[String(name).toLowerCase()] ?? NaN
    if (Number.isNaN(code) || code <= 0 || code > 0x10ffff) return whole
    if (code === 60 && /^[a-z/!?]/i.test(full.slice(offset + whole.length))) return whole
    return String.fromCodePoint(code)
  })
}

/**
 * Text without HTML tags, written out or still encoded ("Osaka <i>danjiri</i>
 * float festival" → "Osaka danjiri float festival"); a title showed the tags
 * on Oct 11, 2026.
 */
export function stripTags(text: string): string {
  return text.replace(/(?:<|&lt;)\/?[a-z][^<>]*?(?:>|&gt;)/gi, '')
}

const BLOCK_TAG = /(?:<|&lt;)\/?(?:p|br|hr|li|ul|ol|div|h[1-6]|blockquote|table|tr|td|th|figure|figcaption|section|article|header|footer)\b[^<>]*?(?:>|&gt;)/gi
/** An XML declaration inside a description (Shafaq News starts every summary with one, Oct 20, 2026) */
const XML_DECL = /(?:<|&lt;)\?xml\b[^<>]*?\?(?:>|&gt;)/gi
/**
 * An HTML comment, written out or encoded: WordPress's block editor leaves "<!-- wp:paragraph -->"
 * around each paragraph, and Gazeta Express (Kosovo) sends them in every summary (Oct 31, 2026,
 * round 8); summaries showed them as text
 */
const HTML_COMMENT = /(?:<|&lt;)!--[\s\S]*?--(?:>|&gt;)/g
const ANY_TAG = /(?:<|&lt;)\/?[a-z][^<>]*?(?:>|&gt;)/gi
/** A tag cut off where a description was clipped ('… &lt;div class="field') */
const CUT_TAG = /(?:<|&lt;)\/?[a-z][^<>]*$/i

/** Whether text has HTML tags, written out or encoded */
export const HTML_TAG_RE = /(?:<|&lt;)\/?[a-z][^<>]*?(?:>|&gt;)/i

/**
 * Feed HTML as plain text: tags gone, also when the feed sent its HTML
 * encoded ("&lt;p&gt;": 119 of 3,211 recent summaries showed the codes on
 * Oct 11, 2026, from Dawn, Middle East Eye, The Straits Times, The Guardian
 * and Al-Monitor), paragraphs and list items kept apart, codes decoded.
 * Codes are decoded twice: a feed that encodes its HTML encodes the codes in
 * it too ("a&amp;nbsp;simplified", LSM's English feed, Oct 31, 2026).
 */
export function feedText(html: string): string {
  const strip = (t: string) => t.replace(HTML_COMMENT, ' ').replace(XML_DECL, ' ').replace(BLOCK_TAG, ' ').replace(ANY_TAG, '').replace(CUT_TAG, '')
  return strip(decodeEntities(decodeEntities(strip(html)))).replace(/\s+/g, ' ').trim()
}

/** Text cut to at most `max` characters at a word, ending in "…" when cut */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:–—-]+$/u, '')}…`
}

/** A headline as it should read: codes decoded, tags gone */
export function cleanTitle(title: string): string {
  return stripTags(decodeEntities(title)).replace(/\s{2,}/g, ' ').trim()
}

/** A website's address as one word, without "www." ("https://www.livemint.com/x" → "livemintcom") */
function siteWord(url: string | null | undefined): string {
  try {
    return new URL(url ?? '').hostname.toLowerCase().replace(/^(?:www|m|amp|edition)\./, '').replace(/[^a-z0-9]/g, '')
  } catch {
    return ''
  }
}

/** Words too common to tie a headline's last part to a website by themselves */
const COMMON_SITE_WORDS = new Set([
  'news', 'times', 'daily', 'post', 'world', 'online', 'today', 'live', 'update', 'updates', 'report',
  'video', 'videos', 'photos', 'latest', 'first', 'media', 'press', 'journal', 'star', 'mail', 'express',
  'global', 'national', 'local', 'city', 'state', 'government', 'people', 'life', 'health', 'business',
  'sport', 'sports', 'tech', 'money', 'more', 'says', 'with', 'from', 'this', 'that', 'what', 'over',
])

/** The separator before an outlet's name in a page title: " - ", " – ", " — ", " | " */
export const OUTLET_SUFFIX_SQL = '\\s[-–—|]\\s[^-–—|]{2,60}$'

/**
 * A headline without the outlet's name its page title ends with ("… - The
 * Korea Times", "… | Mint"), when that name matches the article's website.
 * GDELT takes headlines from the article page's title, which usually carries
 * it (Oct 11, 2026: 169 of 2,600 recent stories). A last part that isn't the
 * outlet ("… — Treasury Secretary", "… - man arrested") stays.
 */
export function withoutOutletName(title: string, url: string | null | undefined): string {
  const chinese = CHINESE_SITE_TAIL.exec(title.trim())
  if (chinese) return chinese[1]!.trim()
  const site = siteWord(url)
  if (!site) return title
  const m = LAST_PART.exec(title.trim())
  if (!m) return title
  if (namesSite(m[2]!, site)) return m[1]!.trim()
  // The outlet's name with its slogan after it: "31 killed in Egypt in fuel tanker explosion - News Today | First
  // with the news" (newstodaynet.com, Nov 27, 2026; posted to Bluesky so): the slogan names no website, the part
  // before it does, and both go
  const before = LAST_PART.exec(m[1]!.trim())
  if (before && m[2]!.trim().split(/\s+/).length <= 7 && namesSite(before[2]!, site)) return before[1]!.trim()
  return title
}

/**
 * Chinese sites end a page title with "_" and their own name ("…落地见效_中国经济网——国家经济门户", Dec 17,
 * 2026): a short last part of Chinese characters after the only "_" of a headline that has Chinese before it
 */
const CHINESE_SITE_TAIL = /^([^_]*[\u4e00-\u9fff][^_]{3,})_[\u4e00-\u9fffA-Za-z0-9\s—–-]{2,20}$/u

/** A page title's last part after " - ", " – ", " — " or " | ", and what comes before it (at least 20 characters) */
const LAST_PART = /^(.{20,}?)\s+[-–—|]\s+([^-–—|]{2,60})$/u

/** Whether a page title's last part is the outlet's name: its letters, or one uncommon word of it, are in the website's address */
function namesSite(part: string, site: string): boolean {
  const name = part.trim()
  if (name.split(/\s+/).length > 7) return false
  const whole = name.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '')
  return (whole.length >= 3 && site.includes(whole))
    || name.toLowerCase().split(/[^a-z0-9]+/).some(w => w.length >= 4 && !COMMON_SITE_WORDS.has(w) && site.includes(w))
}

/** A link with "&amp;" written out as "&" (GDACS report links didn't open) */
export function cleanUrl(url: string): string {
  return url.replace(/&amp;/gi, '&')
}

/** Text that still has HTML codes worth decoding (any name decodeEntities knows), or tags (for the repair) */
export const ENCODED_TEXT_RE = new RegExp(`&(?:#x[0-9a-f]+|#\\d+|${Object.keys(NAMED_CODES).join('|')});|<\\/?[a-z][^<>]*>`, 'i')

/**
 * Feed footers and pitches that aren't part of the story (Oct 11, 2026: 11 of
 * the 100 newest summaries): WordPress's "The post <title> appeared first on
 * <site>.", "Read More: <link>", a trailing "Continue reading" or "Read more",
 * "[…]" (shown as "…"), The Guardian's "Get our breaking news email, free app
 * or daily news podcast", newsletter and subscription pitches, and Middle
 * East Eye's "Submitted by" left at the end; since Oct 20, 2026 a WordPress
 * membership plugin's "To access this post, you must purchase …" (Post-Courier).
 */
const FEED_FOOTERS: Array<[RegExp, string]> = [
  // also glued to the summary's last word ("…wind farmThe post …", Balkan Green Energy News, Oct 31, 2026)
  [/\s*(?:\b|(?<=[a-z]))The post\s.{1,400}?\sappeared first on\s[^.\n]{1,120}\.?/gi, ''],
  [/\s*\bRead more\s*:\s*https?:\/\/\S+/gi, ''],
  [/\s*\b(?:Continue reading|Read more)(?:\s*(?:\.\.\.|…|»|→))?\s*$/i, ''],
  [/\s*\[(?:…|\.\.\.|&hellip;|&#8230;)\]/g, '…'],
  [/\s*\bGet our [^.]{0,100}?\b(?:emails?|newsletters?)\b[^.]{0,80}?\bpodcast\b\.?/gi, ''],
  [/\s*\bSubscribe (?:to [^.]{0,80}?\bnewsletter|now)\b[^.]*\.?/gi, ''],
  [/\s*\bSubmitted by\b[^.]{0,80}$/i, ''],
  // A WordPress membership plugin's paywall line (Post-Courier ends every summary with it, Oct 20, 2026)
  [/\s*\bTo access this post, you must purchase\b[^.]{0,600}\./gi, ''],
  // WordPress's "appeared first on" in French, Spanish and Portuguese (Oct 20, 2026: the round-3 feeds)
  [/\s*\bL[’']article\s.{1,400}?\sest apparu en premier sur\s[^.\n]{1,120}\.?/gi, ''],
  [/\s*\bLa entrada\s.{1,400}?\sse public[oó] primero en\s[^.\n]{1,120}\.?/gi, ''],
  [/\s*\bO post\s.{1,400}?\sapareceu primeiro em\s[^.\n]{1,120}\.?/gi, ''],
  // ...and in the languages added on Oct 31, 2026 (round 6): German, Italian, Dutch, Danish, Catalan, Romanian, Slovene, Albanian
  [/\s*\bDer Beitrag\s.{1,400}?\serschien zuerst auf\s[^.\n]{1,120}\.?/gi, ''],
  [/\s*\bL[’']articolo\s.{1,400}?\s(?:proviene da|sembra essere il primo su)\s[^.\n]{1,120}\.?/gi, ''],
  [/\s*\bHet bericht\s.{1,400}?\sverscheen eerst op\s[^.\n]{1,120}\.?/gi, ''],
  [/\s*\bIndlægget\s.{1,400}?\sblev vist første gang på\s[^.\n]{1,120}\.?/gi, ''],
  [/\s*\bL[’']entrada\s.{1,400}?\sha aparegut primer a\s[^.\n]{1,120}\.?/gi, ''],
  [/\s*\bArticolul\s.{1,400}?\sapare prima dat[ăa] [îi]n\s[^.\n]{1,120}\.?/gi, ''],
  [/\s*\bPrispevek\s.{1,400}?\sse je najprej pojavil na\s[^.\n]{1,120}\.?/gi, ''],
  [/\s*\bPostimi\s.{1,400}?\su shfaq s[ëe] pari n[ëe]\s[^.\n]{1,120}\.?/gi, ''],
  // Radio Ndeke Luka's language switch (French, Sango) at the start of its summaries
  [/^\s*Fr\s*:\s*Sa\s*:\s*/i, ''],
  // Round 8 (Oct 31, 2026): News Diggers' paywall line, its whole summary, and the Eswatini
  // Observer's reading-time note at the start of each
  [/\s*\bThis content is for members only\.(?:\s*Visit the site and log in\/register to read\.?)?/gi, ''],
  [/^\s*Reading Time:\s*\d+\s*minutes?\s*/i, ''],
]

/** A feed's description without its footers (see FEED_FOOTERS) */
export function cleanSummary(text: string): string {
  let out = text
  for (const [re, by] of FEED_FOOTERS) out = out.replace(re, by)
  return out.replace(/\s{2,}/g, ' ').trim()
}

/** Text with a feed footer or HTML worth removing (for the repair; ~* is case-insensitive) */
export const FEED_FOOTER_SQL = '(appeared first on|read more\\s*:\\s*https?://|&lt;/?[a-z]|<[a-z/]|get our .{1,120}podcast|subscribe (to|now)|submitted by)'

/**
 * The note the RSS reader added to every summary until Oct 11, 2026 —
 * "Source: Middle East Eye (reliability: 74%, bias: center-left)." and, for
 * state-run outlets, "⚠️ This outlet is state-controlled and may reflect
 * official government positions." It was in 277 of the 500 newest summaries
 * (and all that 238 of them said besides the headline). It read as the
 * story's reliability ("76%" beside a 100% score) and went into the AI
 * summaries' input; the outlet and its state-media tag are on the signal.
 */
const OUTLET_NOTES: RegExp[] = [
  /\s*\bSource: [^\n]{1,160}? \(reliability: \d{1,3}%, bias: [\w -]{1,40}\)\.?/g,
  /\s*⚠️?\s*This outlet is state-controlled and may reflect official government positions\.?/g,
]

/** Summaries that still carry the note (a Postgres ~ pattern, for the repair) */
export const OUTLET_NOTE_SQL = 'Source: .{1,160} \\(reliability: [0-9]{1,3}%, bias: '

/** Text to compare with a headline: lower case, single spaces, no punctuation or quotes at either end */
function comparable(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'“”‘’«»([-]+/u, '')
    .replace(/[\s"'“”‘’«»)\].,:;!?…-]+$/u, '')
}

/** Whether a summary says nothing but the headline ("Title." under "Title") */
export function repeatsTitle(summary: string, title: string): boolean {
  const s = comparable(summary)
  return s === '' || s === comparable(title)
}

/**
 * A summary as it should be stored: without the outlet note and feed footers,
 * or null when nothing but the headline is left.
 */
export function summaryWithoutNotes(summary: string | null | undefined, title: string): string | null {
  if (typeof summary !== 'string') return null
  let out = summary
  for (const re of OUTLET_NOTES) out = out.replace(re, '')
  out = cleanSummary(out)
  return repeatsTitle(out, title) ? null : out
}

/**
 * Whether a summary says more than its headline: not empty, not the headline
 * again, and not just its beginning (the word rules in classify.ts give the
 * headline's first 150 characters as the summary)
 */
export function saysMore(summary: string | null | undefined, title: string): summary is string {
  if (typeof summary !== 'string') return false
  const s = comparable(summary)
  if (s === '') return false
  const t = comparable(title)
  return s !== t && !t.startsWith(s)
}

/**
 * The older news reader's summary for a report (H-0024, Oct 20, 2026): the
 * classifier's when it says more than the headline (the word rules only
 * repeat it, which until now was stored, so 12 of the 100 newest reports
 * showed their headline twice), else the article's opening from its feed,
 * cleaned as the newer reader cleans it (sources/news-rss.ts), else none.
 */
export function articleSummary(classified: string | null | undefined, body: string | null | undefined, title: string): string | null {
  const ai = typeof classified === 'string' ? decodeEntities(classified).trim() : null
  if (saysMore(ai, title)) return ai
  if (typeof body !== 'string' || !body.trim()) return null
  const text = HTML_TAG_RE.test(body) ? feedText(body) : decodeEntities(body)
  const clean = summaryWithoutNotes(clipText(cleanSummary(text), 600), title)
  return saysMore(clean, title) ? clean : null
}

/**
 * A story post's text (the automated posts in Global Pulse): the headline,
 * and the summary only when it says more. 48 of the 50 newest read
 * "<headline>\n\n<headline>" (H-0024).
 */
export function storyPostText(title: string, summary: string | null | undefined): string {
  return (saysMore(summary, title) ? `${title}\n\n${summary}` : title).slice(0, 2000)
}
