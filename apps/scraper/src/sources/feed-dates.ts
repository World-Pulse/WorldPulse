/**
 * Item dates that JavaScript's own parser can't read (Dec 4, 2026; Devon, 3:47 PM: "Proceed - go ahead ...
 * Fix 14 feeds whose dates the reader can't read"). The Dec 4 feed review read every feed and found 14 whose
 * item dates Date.parse() rejects. The reader then dated each of their items when it first read it, so a
 * story from the morning, first read in the evening, came in as the evening's. Twelve write a date of their own:
 *
 *   SIPRI                          04 Dec 2026 11:15:00 CET            a zone's name (Japan's FSA: JST)
 *   Il Mattino, Il Messaggero,     ven, 04 dic 2026 13:28:05 +0100     the month in Italian (SinEmbargo's in
 *   Il Gazzettino                                                      Spanish; KNR's maj and okt in Danish)
 *   NL Times                       4 December 2026 - 21:10             no zone: Amsterdam's time
 *   El Khabar, Le Soir d'Algérie   21:24 | 04-12-2026                  no zone: Algiers's time
 *   Youm7                          الجمعة، 04 ديسمبر 2026 09:36 م       Arabic, م for p.m.: Cairo's time
 *   Al-Ayyam (Yemen)               اليوم - الساعة 11:32 م               "today, at 11:32 p.m.": Aden's time
 *   RTCG                           04.12.2026T21:18:00 +0100
 *
 * The other two: Nikkei Asia's feed dates nothing, and the Greenland government's dates only its links
 * (dateFromLink reads those). readFeedDate gives a date it understands as an ISO time; a date Date.parse()
 * already reads, or one it doesn't understand, comes back as it was, so nothing else changes.
 */
import { decodeEntities } from '../pipeline/text'

export interface FeedDateOptions {
  /** The feed's own time zone (IANA name), for a date written without one */
  timeZone?: string
  /** Now, for "today" and "yesterday" */
  now?: number
}

/** Month stems in English, French, Italian, Spanish, Portuguese, German, Dutch, Danish, Swedish and Indonesian */
const MONTH_STEMS: Readonly<Record<string, number>> = {
  jan: 1, gen: 1, ene: 1,
  feb: 2, fev: 2,
  mar: 3, mrz: 3, mrt: 3, mae: 3,
  apr: 4, abr: 4, avr: 4,
  may: 5, mai: 5, mag: 5, mei: 5, maj: 5,
  jun: 6, juin: 6, giu: 6,
  jul: 7, juil: 7, lug: 7,
  aug: 8, aou: 8, ago: 8, agu: 8,
  sep: 9, set: 9,
  oct: 10, okt: 10, ott: 10, out: 10,
  nov: 11,
  dec: 12, dic: 12, dez: 12, des: 12,
}

/** Arabic month names: Egypt and the Gulf, the Maghreb, the Levant (hamza and alif forms written plain) */
const ARABIC_MONTHS: Readonly<Record<string, number>> = {
  يناير: 1, فبراير: 2, مارس: 3, ابريل: 4, مايو: 5, يونيو: 6, يونيه: 6, يوليو: 7, يوليه: 7,
  اغسطس: 8, سبتمبر: 9, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12,
  جانفي: 1, فيفري: 2, افريل: 4, ماي: 5, جوان: 6, جويلية: 7, جويلييه: 7, اوت: 8,
  شباط: 2, اذار: 3, نيسان: 4, ايار: 5, حزيران: 6, تموز: 7, اب: 8, ايلول: 9,
}

/**
 * Hindi month names (Dec 6, 2026: Mongabay Hindi dates its items "03 दिसम्बर 2026 12:48:28 +0000"), with and without
 * the nasal sign's other spelling; the dot under "फ़" (nukta) is dropped before the look-up
 */
const HINDI_MONTHS: Readonly<Record<string, number>> = {
  जनवरी: 1, फरवरी: 2, मार्च: 3, अप्रैल: 4, अप्रेल: 4, मई: 5, जून: 6, जुलाई: 7, अगस्त: 8,
  सितंबर: 9, सितम्बर: 9, अक्टूबर: 10, अक्तूबर: 10, नवंबर: 11, नवम्बर: 11, दिसंबर: 12, दिसम्बर: 12,
}

/** The Levant's four months of two words, read as one */
const LEVANT_PAIRS: ReadonlyArray<readonly [RegExp, string]> = [
  [/كانون\s+الثاني/g, 'يناير'], [/تشرين\s+الاول/g, 'اكتوبر'], [/تشرين\s+الثاني/g, 'نوفمبر'], [/كانون\s+الاول/g, 'ديسمبر'],
]

/** A month from its word in any of the languages above, or 0 */
export function monthNumber(word: string): number {
  const arabic = plainArabic(word)
  if (ARABIC_MONTHS[arabic]) return ARABIC_MONTHS[arabic]
  const hindi = word.normalize('NFD').replace(/़/g, '')
  if (HINDI_MONTHS[hindi]) return HINDI_MONTHS[hindi]
  const w = word.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\.$/, '')
  if (!/^[a-z]{3,12}$/.test(w)) return 0
  return MONTH_STEMS[w.slice(0, 4)] ?? MONTH_STEMS[w.slice(0, 3)] ?? 0
}

const plainArabic = (s: string) => s.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[ً-ْ]/g, '')

/**
 * Zones by the names feeds write, in minutes ahead of UTC. Names that stand for more than one zone (IST: India,
 * Ireland or Israel; AST; BDT) aren't here: a date that names one is left as it was.
 */
const ZONES: Readonly<Record<string, number>> = {
  UTC: 0, GMT: 0, UT: 0, Z: 0, WET: 0, WEST: 60, BST: 60, CET: 60, CEST: 120, MET: 60, MEST: 120,
  EET: 120, EEST: 180, MSK: 180, TRT: 180, GST: 240, PKT: 300, NPT: 345, ICT: 420, WIB: 420, WITA: 480,
  WIT: 540, HKT: 480, SGT: 480, MYT: 480, PHT: 480, AWST: 480, JST: 540, KST: 540, ACST: 570, ACDT: 630,
  AEST: 600, AEDT: 660, NZST: 720, NZDT: 780, SAST: 120, CAT: 120, EAT: 180, WAT: 60,
  ART: -180, BRT: -180, CLT: -240, CLST: -180, COT: -300, PET: -300, VET: -240, BOT: -240, UYT: -180,
  EST: -300, EDT: -240, CST: -360, CDT: -300, MST: -420, MDT: -360, PST: -480, PDT: -420,
}

/**
 * The time zone of each country that keeps one (IANA names), for a feed that writes its times without a zone.
 * Countries with more than one (the US, Canada, Mexico, Brazil, Russia, Australia, Indonesia, Kazakhstan, DR Congo,
 * Mongolia and others) aren't here: such a feed's zone-less dates are left as they were.
 */
export const COUNTRY_TIME_ZONES: Readonly<Record<string, string>> = {
  // Europe
  GB: 'Europe/London', IE: 'Europe/Dublin', PT: 'Europe/Lisbon', ES: 'Europe/Madrid', FR: 'Europe/Paris',
  BE: 'Europe/Brussels', NL: 'Europe/Amsterdam', LU: 'Europe/Luxembourg', DE: 'Europe/Berlin', AT: 'Europe/Vienna',
  CH: 'Europe/Zurich', IT: 'Europe/Rome', MT: 'Europe/Malta', DK: 'Europe/Copenhagen', NO: 'Europe/Oslo',
  SE: 'Europe/Stockholm', FI: 'Europe/Helsinki', IS: 'Atlantic/Reykjavik', EE: 'Europe/Tallinn', LV: 'Europe/Riga',
  LT: 'Europe/Vilnius', PL: 'Europe/Warsaw', CZ: 'Europe/Prague', SK: 'Europe/Bratislava', HU: 'Europe/Budapest',
  SI: 'Europe/Ljubljana', HR: 'Europe/Zagreb', BA: 'Europe/Sarajevo', RS: 'Europe/Belgrade', ME: 'Europe/Podgorica',
  MK: 'Europe/Skopje', AL: 'Europe/Tirane', XK: 'Europe/Belgrade', GR: 'Europe/Athens', BG: 'Europe/Sofia',
  RO: 'Europe/Bucharest', MD: 'Europe/Chisinau', UA: 'Europe/Kyiv', BY: 'Europe/Minsk', CY: 'Asia/Nicosia',
  TR: 'Europe/Istanbul', GE: 'Asia/Tbilisi', AM: 'Asia/Yerevan', AZ: 'Asia/Baku', AD: 'Europe/Andorra',
  MC: 'Europe/Monaco', SM: 'Europe/San_Marino', LI: 'Europe/Vaduz', VA: 'Europe/Vatican',
  // The Middle East and North Africa
  IL: 'Asia/Jerusalem', PS: 'Asia/Gaza', JO: 'Asia/Amman', LB: 'Asia/Beirut', SY: 'Asia/Damascus',
  IQ: 'Asia/Baghdad', IR: 'Asia/Tehran', SA: 'Asia/Riyadh', YE: 'Asia/Aden', OM: 'Asia/Muscat', AE: 'Asia/Dubai',
  QA: 'Asia/Qatar', BH: 'Asia/Bahrain', KW: 'Asia/Kuwait', EG: 'Africa/Cairo', LY: 'Africa/Tripoli',
  TN: 'Africa/Tunis', DZ: 'Africa/Algiers', MA: 'Africa/Casablanca', SD: 'Africa/Khartoum', SS: 'Africa/Juba',
  // Sub-Saharan Africa
  NG: 'Africa/Lagos', GH: 'Africa/Accra', SN: 'Africa/Dakar', CI: 'Africa/Abidjan', ML: 'Africa/Bamako',
  BF: 'Africa/Ouagadougou', NE: 'Africa/Niamey', TD: 'Africa/Ndjamena', CM: 'Africa/Douala', GA: 'Africa/Libreville',
  CG: 'Africa/Brazzaville', CF: 'Africa/Bangui', GQ: 'Africa/Malabo', BJ: 'Africa/Porto-Novo', TG: 'Africa/Lome',
  GN: 'Africa/Conakry', GW: 'Africa/Bissau', SL: 'Africa/Freetown', LR: 'Africa/Monrovia', GM: 'Africa/Banjul',
  MR: 'Africa/Nouakchott', CV: 'Atlantic/Cape_Verde', ST: 'Africa/Sao_Tome', ET: 'Africa/Addis_Ababa',
  ER: 'Africa/Asmara', DJ: 'Africa/Djibouti', SO: 'Africa/Mogadishu', KE: 'Africa/Nairobi', UG: 'Africa/Kampala',
  TZ: 'Africa/Dar_es_Salaam', RW: 'Africa/Kigali', BI: 'Africa/Bujumbura', MW: 'Africa/Blantyre', ZM: 'Africa/Lusaka',
  ZW: 'Africa/Harare', MZ: 'Africa/Maputo', AO: 'Africa/Luanda', NA: 'Africa/Windhoek', BW: 'Africa/Gaborone',
  ZA: 'Africa/Johannesburg', LS: 'Africa/Maseru', SZ: 'Africa/Mbabane', MG: 'Indian/Antananarivo',
  MU: 'Indian/Mauritius', SC: 'Indian/Mahe', KM: 'Indian/Comoro',
  // Asia
  IN: 'Asia/Kolkata', PK: 'Asia/Karachi', BD: 'Asia/Dhaka', NP: 'Asia/Kathmandu', LK: 'Asia/Colombo',
  BT: 'Asia/Thimphu', MV: 'Indian/Maldives', AF: 'Asia/Kabul', CN: 'Asia/Shanghai', HK: 'Asia/Hong_Kong',
  MO: 'Asia/Macau', TW: 'Asia/Taipei', JP: 'Asia/Tokyo', KR: 'Asia/Seoul', KP: 'Asia/Pyongyang', PH: 'Asia/Manila',
  VN: 'Asia/Ho_Chi_Minh', TH: 'Asia/Bangkok', KH: 'Asia/Phnom_Penh', LA: 'Asia/Vientiane', MM: 'Asia/Yangon',
  MY: 'Asia/Kuala_Lumpur', SG: 'Asia/Singapore', BN: 'Asia/Brunei', TL: 'Asia/Dili', UZ: 'Asia/Tashkent',
  TJ: 'Asia/Dushanbe', TM: 'Asia/Ashgabat', KG: 'Asia/Bishkek',
  // The Americas
  CO: 'America/Bogota', PE: 'America/Lima', EC: 'America/Guayaquil', VE: 'America/Caracas', BO: 'America/La_Paz',
  PY: 'America/Asuncion', UY: 'America/Montevideo', AR: 'America/Argentina/Buenos_Aires', CL: 'America/Santiago',
  GT: 'America/Guatemala', SV: 'America/El_Salvador', HN: 'America/Tegucigalpa', NI: 'America/Managua',
  CR: 'America/Costa_Rica', PA: 'America/Panama', CU: 'America/Havana', DO: 'America/Santo_Domingo',
  HT: 'America/Port-au-Prince', JM: 'America/Jamaica', PR: 'America/Puerto_Rico', TT: 'America/Port_of_Spain',
  BB: 'America/Barbados', BS: 'America/Nassau', BZ: 'America/Belize', GY: 'America/Guyana', SR: 'America/Paramaribo',
  AG: 'America/Antigua', DM: 'America/Dominica', GD: 'America/Grenada', KN: 'America/St_Kitts', LC: 'America/St_Lucia',
  VC: 'America/St_Vincent', BM: 'Atlantic/Bermuda', KY: 'America/Cayman',
  // Oceania
  NZ: 'Pacific/Auckland', FJ: 'Pacific/Fiji', PG: 'Pacific/Port_Moresby', SB: 'Pacific/Guadalcanal',
  VU: 'Pacific/Efate', WS: 'Pacific/Apia', TO: 'Pacific/Tongatapu', GU: 'Pacific/Guam', PW: 'Pacific/Palau',
  NR: 'Pacific/Nauru', TV: 'Pacific/Funafuti', MH: 'Pacific/Majuro', CK: 'Pacific/Rarotonga', NC: 'Pacific/Noumea',
}

/** A feed's time zone: its country's, when the country keeps one */
export function feedTimeZone(source: { countryCode: string }): string | undefined {
  return COUNTRY_TIME_ZONES[source.countryCode]
}

/**
 * An item's date as an ISO time when it is written in one of the forms above; any other value as it was
 * ('' stays '', and a date Date.parse() reads is left to it).
 */
export function readFeedDate(raw: string, opts: FeedDateOptions = {}): string {
  const value = (raw || '').trim()
  if (!value || !Number.isNaN(Date.parse(value))) return value
  let t: number | null = null
  try {
    t = understood(value, opts)
  } catch {
    t = null                                                                       // a zone the runtime doesn't know
  }
  return t === null || !Number.isFinite(t) ? value : new Date(t).toISOString()
}

function understood(raw: string, opts: FeedDateOptions): number | null {
  let s = decodeEntities(raw)
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0))
    .replace(/\s+/g, ' ')
    .trim()
  s = plainArabic(s)
  for (const [pair, month] of LEVANT_PAIRS) s = s.replace(pair, month)
  return namedMonth(s, opts) ?? numericDate(s, opts) ?? relativeDay(s, opts)
}

// The time after a date: "13:28:05", "- 21:10", "T21:18:00", "à 21h10", "الساعة 11:32 م", with a.m. or p.m.
const TIME = /^\s*(?:[,|T–-]\s*)*(?:(?:at|à|a las|alle|om|um|kl\.?|الساعة)\s*)?(\d{1,2})[:h.](\d{2})(?:[:.](\d{2}))?(?:\.\d+)?\s*(a\.?m\.?|p\.?m\.?|مساء|صباحا|ص|م)?(?![\p{L}])/iu
// A zone after the time: "+0100", "+01:00", "GMT+3", "-0200", or a name such as CET
const OFFSET = /^\s*(?:(?:GMT|UTC|UT)\s*)?([+-])(\d{1,2}):?(\d{2})?(?!\d)/
const ZONE_NAME = /^\s*\(?([A-Z]{1,5})\)?(?![\p{L}])/u

interface Clock { h: number; mi: number; s: number; rest: string }

function clock(text: string): Clock | null {
  const m = TIME.exec(text)
  if (!m) return null
  let h = Number(m[1])
  const marker = (m[4] || '').toLowerCase()
  const pm = marker.startsWith('p') || marker === 'م' || marker === 'مساء'
  const am = marker.startsWith('a') || marker === 'ص' || marker === 'صباحا'
  if (pm && h < 12) h += 12
  if (am && h === 12) h = 0
  return { h, mi: Number(m[2]), s: Number(m[3] || 0), rest: text.slice(m[0].length) }
}

/** Minutes ahead of UTC written after the time; undefined for none, null for a zone that can't be told */
function writtenOffset(text: string): number | null | undefined {
  const o = OFFSET.exec(text)
  if (o) {
    const mins = Number(o[2]) * 60 + Number(o[3] || 0)
    return mins > 14 * 60 ? null : (o[1] === '-' ? -mins : mins)
  }
  const z = ZONE_NAME.exec(text)
  if (z) return z[1] in ZONES ? ZONES[z[1]] : null
  return undefined
}

function at(y: number, mo: number, d: number, c: Clock | null, opts: FeedDateOptions, after: string): number | null {
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null
  const day = new Date(Date.UTC(y, mo - 1, d))
  if (day.getUTCMonth() !== mo - 1) return null                                   // 31 November
  if (!c) {
    // A day without a time, as a news sitemap's: today's (or a later day's) counts as now, an earlier day's as its noon UTC
    const today = new Date(opts.now ?? Date.now()).toISOString().slice(0, 10)
    const iso = day.toISOString().slice(0, 10)
    return iso >= today ? null : Date.UTC(y, mo - 1, d, 12)
  }
  if (c.h > 23 || c.mi > 59 || c.s > 59) return null
  const offset = writtenOffset(after)
  if (offset === null) return null
  if (offset !== undefined) return Date.UTC(y, mo - 1, d, c.h, c.mi, c.s) - offset * 60_000
  if (!opts.timeZone) return null
  const t = utcFromLocal(y, mo, d, c.h, c.mi, c.s, opts.timeZone)
  return Number.isFinite(t) ? t : null
}

/** "04 dic 2026 13:28:05 +0100", "4 December 2026 - 21:10", "04 ديسمبر 2026 09:36 م", "Dic 04, 2026 10:00" */
function namedMonth(s: string, opts: FeedDateOptions): number | null {
  // A month's word may carry vowel signs (Hindi "दिसम्बर"), so marks are read as part of it
  const dayFirst = /(\d{1,2})\.?\s+(\p{L}[\p{L}\p{M}]*)\.?,?\s+(\d{4})/u.exec(s)
  if (dayFirst && monthNumber(dayFirst[2])) {
    const rest = s.slice(dayFirst.index + dayFirst[0].length)
    const c = clock(rest)
    return at(Number(dayFirst[3]), monthNumber(dayFirst[2]), Number(dayFirst[1]), c, opts, c ? c.rest : rest)
  }
  const monthFirst = /(\p{L}[\p{L}\p{M}]*)\.?\s+(\d{1,2}),?\s+(\d{4})/u.exec(s)
  if (monthFirst && monthNumber(monthFirst[1])) {
    const rest = s.slice(monthFirst.index + monthFirst[0].length)
    const c = clock(rest)
    return at(Number(monthFirst[3]), monthNumber(monthFirst[1]), Number(monthFirst[2]), c, opts, c ? c.rest : rest)
  }
  return null
}

/** "04.12.2026T21:18:00 +0100", "21:24 | 04-12-2026": the day first, the time after or before it */
function numericDate(s: string, opts: FeedDateOptions): number | null {
  const m = /(?<![\d./-])(\d{1,2})([./-])(\d{1,2})\2(\d{4})(?!\d)/.exec(s)
  if (!m) return null
  let [d, mo] = [Number(m[1]), Number(m[3])]
  if (mo > 12 && d <= 12) [d, mo] = [mo, d]                                        // a month-first date
  const rest = s.slice(m.index + m[0].length)
  const after = clock(rest)
  if (after) return at(Number(m[4]), mo, d, after, opts, after.rest)
  const before = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*[|,–-]?\s*$/i.exec(s.slice(0, m.index))
  const c = before ? clock(before[0].replace(/\s*[|,–-]?\s*$/, '')) : null
  return at(Number(m[4]), mo, d, c, opts, rest)
}

/** "اليوم - الساعة 11:32 م" (today, at 11:32 p.m.) or "yesterday, 10:00": the feed's own day */
function relativeDay(s: string, opts: FeedDateOptions): number | null {
  const m = /(اليوم|امس|البارحة|today|yesterday)/iu.exec(s)
  if (!m || !opts.timeZone) return null
  const c = clock(s.slice(m.index + m[0].length))
  if (!c) return null
  const back = /^(اليوم|today)$/i.test(m[1]) ? 0 : 1
  const now = opts.now ?? Date.now()
  const [y, mo, d] = localDay(now, opts.timeZone)
  const on = (daysBack: number) => {
    const day = new Date(Date.UTC(y, mo - 1, d - daysBack))
    return at(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), c, opts, c.rest)
  }
  // A feed written just before the site's midnight still says "today" just after it (Al-Ayyam, read at
  // 00:05 in Aden, called 11:32 p.m. "today"): a time that would lie ahead is the day before's
  const t = on(back)
  return t !== null && t > now + 15 * 60_000 ? on(back + 1) : t
}

// ─── Local times ─────────────────────────────────────────────────────────────

const formats = new Map<string, Intl.DateTimeFormat>()

function zoneFormat(timeZone: string): Intl.DateTimeFormat {
  let f = formats.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
    formats.set(timeZone, f)
  }
  return f
}

function zoneParts(at: number, timeZone: string): number[] {
  const parts = zoneFormat(timeZone).formatToParts(new Date(at))
  const n = (type: string) => Number(parts.find(p => p.type === type)?.value)
  return [n('year'), n('month'), n('day'), n('hour') % 24, n('minute'), n('second')]
}

function localDay(at: number, timeZone: string): [number, number, number] {
  const [y, mo, d] = zoneParts(at, timeZone)
  return [y, mo, d]
}

/** Milliseconds a zone is ahead of UTC at an instant */
function zoneOffsetMs(timeZone: string, at: number): number {
  const [y, mo, d, h, mi, s] = zoneParts(at, timeZone)
  return Date.UTC(y, mo - 1, d, h, mi, s) - Math.floor(at / 1000) * 1000
}

/** The instant a zone's clock shows a given local time */
export function utcFromLocal(y: number, mo: number, d: number, h: number, mi: number, s: number, timeZone: string): number {
  const local = Date.UTC(y, mo - 1, d, h, mi, s)
  try {
    const first = local - zoneOffsetMs(timeZone, local)
    return local - zoneOffsetMs(timeZone, first)
  } catch {
    return NaN
  }
}
