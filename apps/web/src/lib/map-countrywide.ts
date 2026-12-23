/**
 * Stories about a whole country, drawn as the country (Dec 8, 2026; the map accuracy kit's plan, item 1).
 *
 * A story whose text names its country but no town in it gets the country's own name as its place, and the
 * collector pins it on the capital (apps/scraper/src/pipeline/world-countries.ts: "capital (where a
 * country-level story is pinned)"). On Dec 8, 1,421 of the 3,000 stories the map loads for a day (47%) were
 * like that: Washington had 223 stories on it, 212 of them about the United States as a whole. On the capital
 * they make capitals look busier than they are, and show readers a place the story never named.
 */

import { SEVERITY_RANK } from './map-style'

/**
 * The collector's name for each country, as it writes it for a country-wide story's place (world-countries.ts:
 * KNOWN_COUNTRY_NAMES, then MORE_COUNTRIES; __tests__/map-countrywide-dec8.test.ts keeps the two in step)
 */
export const COUNTRY_PLACE_NAME: Record<string, string> = {
  AD: 'Andorra', AE: 'United Arab Emirates', AF: 'Afghanistan', AG: 'Antigua and Barbuda', AI: 'Anguilla',
  AL: 'Albania', AM: 'Armenia', AO: 'Angola', AR: 'Argentina', AT: 'Austria', AU: 'Australia', AW: 'Aruba',
  AZ: 'Azerbaijan', BA: 'Bosnia and Herzegovina', BB: 'Barbados', BD: 'Bangladesh', BE: 'Belgium',
  BF: 'Burkina Faso', BG: 'Bulgaria', BH: 'Bahrain', BI: 'Burundi', BJ: 'Benin', BL: 'Saint Barthélemy',
  BM: 'Bermuda', BN: 'Brunei', BO: 'Bolivia', BQ: 'Caribbean Netherlands', BR: 'Brazil', BS: 'Bahamas', BT: 'Bhutan',
  BW: 'Botswana', BY: 'Belarus', BZ: 'Belize', CA: 'Canada', CD: 'DR Congo', CF: 'Central African Republic',
  CG: 'Republic of the Congo', CH: 'Switzerland', CL: 'Chile', CM: 'Cameroon', CN: 'China', CO: 'Colombia',
  CR: 'Costa Rica', CU: 'Cuba', CV: 'Cabo Verde', CW: 'Curaçao', CY: 'Cyprus', CZ: 'Czechia', DE: 'Germany',
  DJ: 'Djibouti', DK: 'Denmark', DM: 'Dominica', DO: 'Dominican Republic', DZ: 'Algeria', EC: 'Ecuador',
  EE: 'Estonia', EG: 'Egypt', ER: 'Eritrea', ES: 'Spain', ET: 'Ethiopia', FI: 'Finland', FJ: 'Fiji',
  FM: 'Micronesia', FR: 'France', GA: 'Gabon', GB: 'United Kingdom', GD: 'Grenada', GE: 'Georgia', GH: 'Ghana',
  GL: 'Greenland', GM: 'Gambia', GN: 'Guinea', GP: 'Guadeloupe', GQ: 'Equatorial Guinea', GR: 'Greece',
  GT: 'Guatemala', GW: 'Guinea-Bissau', GY: 'Guyana', HK: 'Hong Kong', HN: 'Honduras', HR: 'Croatia', HT: 'Haiti',
  HU: 'Hungary', ID: 'Indonesia', IE: 'Ireland', IL: 'Israel', IN: 'India', IQ: 'Iraq', IR: 'Iran', IS: 'Iceland',
  IT: 'Italy', JM: 'Jamaica', JO: 'Jordan', JP: 'Japan', KE: 'Kenya', KG: 'Kyrgyzstan', KH: 'Cambodia',
  KI: 'Kiribati', KM: 'Comoros', KN: 'Saint Kitts and Nevis', KP: 'North Korea', KR: 'South Korea', KW: 'Kuwait',
  KY: 'Cayman Islands', KZ: 'Kazakhstan', LA: 'Laos', LB: 'Lebanon', LC: 'Saint Lucia', LI: 'Liechtenstein',
  LK: 'Sri Lanka', LR: 'Liberia', LS: 'Lesotho', LT: 'Lithuania', LU: 'Luxembourg', LV: 'Latvia', LY: 'Libya',
  MA: 'Morocco', MC: 'Monaco', MD: 'Moldova', ME: 'Montenegro', MG: 'Madagascar', MH: 'Marshall Islands',
  MK: 'North Macedonia', ML: 'Mali', MM: 'Myanmar', MN: 'Mongolia', MO: 'Macau', MQ: 'Martinique', MR: 'Mauritania',
  MT: 'Malta', MU: 'Mauritius', MV: 'Maldives', MW: 'Malawi', MX: 'Mexico', MY: 'Malaysia', MZ: 'Mozambique',
  NA: 'Namibia', NC: 'New Caledonia', NE: 'Niger', NG: 'Nigeria', NI: 'Nicaragua', NL: 'Netherlands', NO: 'Norway',
  NP: 'Nepal', NR: 'Nauru', NZ: 'New Zealand', OM: 'Oman', PA: 'Panama', PE: 'Peru', PG: 'Papua New Guinea',
  PH: 'Philippines', PK: 'Pakistan', PL: 'Poland', PR: 'Puerto Rico', PS: 'Palestine', PT: 'Portugal', PW: 'Palau',
  PY: 'Paraguay', QA: 'Qatar', RO: 'Romania', RS: 'Serbia', RU: 'Russia', RW: 'Rwanda', SA: 'Saudi Arabia',
  SB: 'Solomon Islands', SC: 'Seychelles', SD: 'Sudan', SE: 'Sweden', SG: 'Singapore', SI: 'Slovenia',
  SK: 'Slovakia', SL: 'Sierra Leone', SM: 'San Marino', SN: 'Senegal', SO: 'Somalia', SR: 'Suriname',
  SS: 'South Sudan', ST: 'São Tomé and Príncipe', SV: 'El Salvador', SX: 'Sint Maarten', SY: 'Syria', SZ: 'Eswatini',
  TC: 'Turks and Caicos Islands', TD: 'Chad', TG: 'Togo', TH: 'Thailand', TJ: 'Tajikistan', TL: 'Timor-Leste',
  TM: 'Turkmenistan', TN: 'Tunisia', TO: 'Tonga', TR: 'Turkey', TT: 'Trinidad and Tobago', TV: 'Tuvalu',
  TW: 'Taiwan', TZ: 'Tanzania', UA: 'Ukraine', UG: 'Uganda', US: 'United States', UY: 'Uruguay', UZ: 'Uzbekistan',
  VA: 'Vatican City', VC: 'Saint Vincent and the Grenadines', VE: 'Venezuela', VG: 'British Virgin Islands',
  VI: 'US Virgin Islands', VN: 'Vietnam', VU: 'Vanuatu', WS: 'Samoa', XK: 'Kosovo', YE: 'Yemen', ZA: 'South Africa',
  ZM: 'Zambia', ZW: 'Zimbabwe',
}

/** Letters only, without accents or case: "São Tomé and Príncipe" and "Sao Tome and Principe" are one name */
export const foldName = (s: string): string =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const FOLDED: Record<string, string> = Object.fromEntries(
  Object.entries(COUNTRY_PLACE_NAME).map(([code, name]) => [code, foldName(name)]),
)

export interface PlacedStory {
  location_name?: string | null
  country_code?: string | null
}

/** A story about its whole country: its place is its own country's name */
export function isCountryWide(s: PlacedStory): boolean {
  const key = FOLDED[(s.country_code ?? '').toUpperCase()]
  return !!key && typeof s.location_name === 'string' && foldName(s.location_name) === key
}

/** One country's country-wide stories */
export interface CountryWide {
  code: string
  name: string
  count: number
  /** The most serious story's rank, as the map's groups keep it (4 critical, 3 high, 2 medium, 1 low) */
  sev: number
  verified: number
  /** Where the collector pinned them (the capital): where they are drawn when the country has no outline */
  pin: [lng: number, lat: number]
}

interface GatherStory extends PlacedStory {
  lat?: number | null
  lng?: number | null
  severity?: string | null
  status?: string | null
}

/**
 * The stories split into those about a whole country (gathered by country, the most first) and the rest;
 * `members` has each country's own stories
 */
export function gatherCountryWide<T extends GatherStory>(stories: T[]): { wide: CountryWide[]; rest: T[]; members: Map<string, T[]> } {
  const by = new Map<string, CountryWide>()
  const members = new Map<string, T[]>()
  const rest: T[] = []
  for (const s of stories) {
    if (!isCountryWide(s) || s.lat == null || s.lng == null) { rest.push(s); continue }
    const code = String(s.country_code).toUpperCase()
    let g = by.get(code)
    if (!g) {
      g = { code, name: COUNTRY_PLACE_NAME[code]!, count: 0, sev: 1, verified: 0, pin: [Number(s.lng), Number(s.lat)] }
      by.set(code, g)
      members.set(code, [])
    }
    g.count += 1
    g.sev = Math.max(g.sev, SEVERITY_RANK[String(s.severity)] ?? 1)
    if (s.status === 'verified') g.verified += 1
    members.get(code)!.push(s)
  }
  return { wide: [...by.values()].sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)), rest, members }
}

// ─── Where to draw a country ─────────────────────────────────────────────────

type Ring = number[][]
export interface ShapeGeometry { type: 'Polygon' | 'MultiPolygon'; coordinates: unknown }

function ringArea(ring: Ring): number {
  let a = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j]![0]! + ring[i]![0]!) * (ring[j]![1]! - ring[i]![1]!)
  const lat = ring.reduce((s, p) => s + p[1]!, 0) / Math.max(1, ring.length)
  return Math.abs(a / 2) * Math.cos((lat * Math.PI) / 180)
}

function inRing(x: number, y: number, ring: Ring): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as [number, number]
    const [xj, yj] = ring[j] as [number, number]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** How far a point is from the nearest edge of a polygon (degrees of latitude; east-west shrunk by the latitude) */
function edgeDistance(x: number, y: number, rings: Ring[], k: number): number {
  let best = Infinity
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = ring[j]![0]! * k, ay = ring[j]![1]!, bx = ring[i]![0]! * k, by = ring[i]![1]!
      const px = x * k, py = y
      const dx = bx - ax, dy = by - ay
      const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
      if (d < best) best = d
    }
  }
  return best
}

/**
 * The middle of a country to draw it by: inside its biggest piece of land, as far from that piece's edges as a
 * search of the piece finds (so a crescent like Croatia's or a long country like Chile's gets a point on land,
 * where a plain average could fall outside). [lng, lat, room]: room is how far the nearest edge is, in degrees of
 * latitude (about 111 km each), so a marker can step aside that far and stay in the country. Null for no shape.
 */
export function visualMiddle(geometry: ShapeGeometry | null | undefined): [number, number, number] | null {
  if (!geometry) return null
  const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) as Ring[][]
  let piece: Ring[] | null = null
  let area = -1
  for (const poly of polygons) {
    const a = poly[0] ? ringArea(poly[0]) : 0
    if (a > area) { area = a; piece = poly }
  }
  const outer = piece?.[0]
  if (!piece || !outer || outer.length < 3) return null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of outer as Array<[number, number]>) {
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
  }
  const k = Math.cos((((minY + maxY) / 2) * Math.PI) / 180)
  const inside = (x: number, y: number) => inRing(x, y, outer) && !piece!.slice(1).some(hole => inRing(x, y, hole))
  let best: [number, number] | null = null
  let bestD = -1
  const search = (x0: number, y0: number, x1: number, y1: number, n: number) => {
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n; j++) {
        const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * j) / n
        if (!inside(x, y)) continue
        const d = edgeDistance(x, y, piece!, k)
        if (d > bestD) { bestD = d; best = [x, y] }
      }
    }
  }
  search(minX, minY, maxX, maxY, 24)
  if (best) {
    const cx = (maxX - minX) / 24, cy = (maxY - minY) / 24
    const [bx, by] = best as [number, number]
    search(bx - cx, by - cy, bx + cx, by + cy, 8)
  }
  const round = (v: number) => Math.round(v * 100) / 100
  if (best) return [round((best as [number, number])[0]), round((best as [number, number])[1]), round(Math.max(0, bestD))]
  // A sliver the search stepped over: the average of its points, with no room to step aside
  const n = outer.length
  return [round(outer.reduce((s, p) => s + p[0]!, 0) / n), round(outer.reduce((s, p) => s + p[1]!, 0) / n), 0]
}

// ─── Where each country's marker goes ────────────────────────────────────────

/**
 * Each country outline's middle and the room around it ([lng, lat, room in degrees of latitude]), worked out once
 * from public/geo/ne_110m_admin_0_countries.v1.geojson by visualMiddle (the test checks they still agree), so the
 * map needn't load the outlines to place its markers. Countries too small for that file (Singapore, Malta...) have
 * none: their marker stays where the collector pinned the stories, on the capital, which is most of the country.
 */
export const COUNTRY_MIDDLE: Record<string, [number, number, number]> = {
  AE: [54.44, 23.42, 0.79], AF: [66.62, 34.19, 2.74], AL: [20.06, 40.71, 0.54], AM: [44.59, 40.6, 0.59],
  AO: [17.73, -12.9, 4.1], AQ: [112.5, -78.58, 11.18], AR: [-63.93, -30.73, 4.79], AT: [14.56, 47.57, 0.99],
  AU: [132.2, -23.08, 8.37], AZ: [47.17, 40.33, 0.9], BA: [17.96, 44.18, 0.87], BD: [90, 24.04, 1.19],
  BE: [4.68, 50.66, 0.68], BF: [-1.01, 12.82, 1.81], BG: [25.02, 42.61, 1.1], BI: [29.87, -3.45, 0.58],
  BJ: [2.41, 10.52, 1.19], BN: [115, 4.71, 0.37], BO: [-64.68, -16.73, 4.02], BR: [-49.04, -11.82, 9.97],
  BS: [-78.04, 24.68, 0.29], BT: [90.05, 27.52, 0.7], BW: [24.27, -21.96, 3.1], BY: [28.24, 53.39, 1.82],
  BZ: [-88.71, 16.95, 0.42], CA: [-113.45, 58.37, 9.32], CD: [23.26, -1.69, 5.75], CF: [21.72, 6.98, 2.53],
  CG: [15.85, 0.08, 1.65], CH: [7.54, 46.72, 0.76], CI: [-5.58, 7.5, 2.44], CL: [-73.21, -45.92, 1.21],
  CM: [12.17, 4.63, 2.29], CN: [108.19, 32.72, 9.04], CO: [-73.31, 3.37, 3.84], CR: [-84, 10.06, 0.65],
  CU: [-76.43, 20.58, 0.63], CY: [33.63, 35.2, 0.17], CZ: [14.38, 49.92, 1.01], DE: [10.13, 51.86, 2.08],
  DJ: [42.23, 11.54, 0.5], DK: [9.27, 56.4, 0.64], DO: [-70.85, 19.12, 0.71], DZ: [2.73, 27.52, 5.93],
  EC: [-78.4, -1.19, 1.86], EE: [25.84, 58.74, 0.82], EG: [29.39, 25.99, 3.92], EH: [-12.6, 23.91, 0.59],
  ER: [37.94, 16.15, 1.16], ES: [-3.69, 39.44, 2.59], ET: [38.36, 8.59, 4.11], FI: [26.08, 62.64, 1.9],
  FJ: [177.85, -17.85, 0.41], FK: [-58.54, -51.62, 0.36], FR: [2.15, 47.39, 2.67], GA: [10.97, -0.83, 1.89],
  GB: [-1.42, 52.13, 1.36], GE: [42.6, 42.33, 0.73], GH: [-1.23, 6.97, 1.74], GL: [-39.57, 76.02, 5.61],
  GM: [-16, 13.37, 0.24], GN: [-9.88, 10.55, 1.27], GQ: [10.67, 1.66, 0.6], GR: [21.63, 39.46, 0.97],
  GT: [-90.52, 14.97, 1.06], GW: [-15.22, 11.95, 0.66], GY: [-58.87, 5.63, 1.26], HN: [-87.22, 14.75, 1.05],
  HR: [16.52, 45.83, 0.59], HT: [-72.19, 19.27, 0.51], HU: [20, 47.19, 1.02], ID: [114.29, -1.04, 2.31],
  IE: [-7.72, 53.15, 0.89], IL: [34.87, 30.96, 0.4], IN: [79.14, 22.59, 5.96], IQ: [43.07, 33.16, 2.12],
  IR: [55.11, 32.09, 4.65], IS: [-18.74, 64.82, 1.19], IT: [10.66, 45.2, 1.24], JM: [-77.29, 18.1, 0.35],
  JO: [36.39, 30.72, 0.9], JP: [138.92, 36.1, 1.32], KE: [37.87, 0.41, 3.11], KG: [74.86, 41.75, 1.26],
  KH: [104.38, 12.61, 1.75], KP: [126.37, 40.05, 0.93], KR: [127.97, 36.11, 1.19], KW: [47.57, 29.5, 0.5],
  KZ: [69.47, 48.48, 5.65], LA: [102.6, 19.6, 1.26], LB: [36.18, 34.3, 0.3], LK: [80.79, 7.37, 0.96],
  LR: [-10.22, 6.97, 0.97], LS: [28.28, -29.54, 0.65], LT: [24.28, 55.29, 0.96], LU: [5.95, 49.64, 0.16],
  LV: [26.47, 56.67, 0.76], LY: [14.44, 27.35, 4.14], MA: [-6.75, 31.73, 2.07], MD: [28.29, 47.6, 0.52],
  ME: [19.22, 42.89, 0.43], MG: [46.71, -18.11, 2.37], MK: [21.45, 41.58, 0.61], ML: [-1.9, 18.62, 3.64],
  MM: [96, 21.43, 2.74], MN: [104.76, 46.06, 4.03], MR: [-9.73, 19.14, 3.64], MW: [33.68, -13.33, 0.78],
  MX: [-101.97, 23.82, 3.72], MY: [113.83, 2.38, 1.07], MZ: [38.13, -14.08, 2.34], NA: [17.02, -20.35, 3.02],
  NC: [165.67, -21.42, 0.32], NE: [10.05, 17.44, 4.13], NG: [7.27, 9.45, 3.57], NI: [-85.08, 12.56, 1.42],
  NL: [5.71, 52.58, 0.73], NO: [8.83, 60.95, 1.58], NP: [81.86, 29.16, 1], NZ: [169.25, -45.17, 1.19],
  OM: [57.45, 22.17, 1.67], PA: [-80.94, 8.34, 0.51], PE: [-73.05, -13.01, 3.05], PG: [143.25, -5.79, 2.21],
  PH: [121.41, 17.01, 1], PK: [66.88, 27.61, 2.23], PL: [19.57, 52.18, 2.2], PR: [-66.92, 18.24, 0.28],
  PS: [35.28, 31.98, 0.22], PT: [-8.35, 39.05, 0.85], PY: [-60.15, -21.65, 2.05], QA: [51.18, 25.4, 0.38],
  RO: [25.02, 45.77, 1.96], RS: [20.78, 44.13, 0.85], RU: [98.87, 63.61, 11.56], RW: [30.24, -1.84, 0.54],
  SA: [44.93, 23.43, 5.31], SB: [159.35, -8.04, 0.16], SD: [29.49, 16.7, 5.3], SE: [17.73, 64.95, 1.61],
  SI: [14.86, 46.02, 0.43], SK: [19.01, 48.78, 0.65], SL: [-11.86, 8.45, 1.22], SN: [-14.93, 15.22, 1.32],
  SO: [47.15, 9.48, 1.42], SR: [-55.96, 4.18, 1.55], SS: [30.31, 7.15, 2.61], SV: [-89.23, 13.89, 0.43],
  SY: [38.4, 35.08, 1.63], SZ: [31.37, -26.54, 0.58], TD: [19.36, 17.41, 3.86], TF: [69.37, -49.33, 0.41],
  TG: [1.05, 8.9, 0.6], TH: [101.31, 15.51, 2.02], TJ: [72.7, 38.37, 0.96], TL: [125.51, -8.89, 0.33],
  TM: [59.23, 39.48, 1.99], TN: [9.01, 33.76, 1.07], TR: [34.12, 39.38, 2.63], TT: [-61.29, 10.46, 0.37],
  TW: [120.76, 23.46, 0.57], TZ: [34.14, -5.55, 3.87], UA: [32.4, 49.1, 2.44], UG: [32.99, 1.94, 1.8],
  US: [-97.63, 39.01, 9.77], UY: [-55.98, -32.88, 1.81], UZ: [63.78, 41.98, 1.68], VE: [-64.27, 7.16, 2.98],
  VN: [105.38, 21.66, 1.27], VU: [166.92, -15.33, 0.26], XK: [20.91, 42.56, 0.44], YE: [45.01, 15.26, 2.05],
  ZA: [23.04, -30.44, 3.39], ZM: [26.12, -14.82, 2.78], ZW: [29.85, -18.82, 2.59],
}

/** A country's marker shows on the zoomed-out globe only with at least this many stories; all show from WIDE_ALL_ZOOM */
export const WIDE_SMALL = 8
export const WIDE_ALL_ZOOM = 3

export interface ScreenSpot { x: number; y: number }
/**
 * Something drawn on screen a marker shouldn't sit on: a story ring or dot (`id`: its place in the list of groups
 * drawn), or another country's marker (no id)
 */
export interface Obstacle extends ScreenSpot { r: number; id?: number }

export interface PlacedCountry {
  code: string
  count: number
  sev: number
  verified: number
  /** Where it's drawn: the country's middle, or a step aside from it that stays inside the country */
  at: [lng: number, lat: number]
  /** Drawn on screen now (not off screen, nor on the far side of the globe) */
  inView: boolean
  /**
   * No room for it here: it joins this story group instead (`id` of the obstacle), the way groups that would sit on
   * each other join (lib/map-declutter.ts); zooming in sets it apart again
   */
  joinedTo?: number
}

const GAP = 2

/**
 * Where to draw each country's marker in this view: at its middle, or, when that would sit on a story ring (or
 * another country's marker), the nearest free spot no farther from the middle than its edges are, so the marker
 * never leaves its country. With no free spot it joins the story group it sits on (on a phone's whole globe the
 * countries are small), or, sitting only on another country's marker, stays put. The biggest go first; markers too
 * small for this zoom are left out. `place` gives a point's spot on screen (null when it isn't
 * drawn), `unplace` turns a spot back into [lng, lat], and `radius` gives a marker's size for its count.
 */
export function placeCountryWide(
  wide: CountryWide[],
  zoom: number,
  place: (lngLat: [number, number]) => ScreenSpot | null,
  unplace: (spot: ScreenSpot) => [number, number] | null,
  obstacles: Obstacle[],
  radius: (count: number) => number,
): PlacedCountry[] {
  const taken = [...obstacles]
  const out: PlacedCountry[] = []
  const free = (x: number, y: number, r: number) => taken.every(o => Math.hypot(o.x - x, o.y - y) >= o.r + r + GAP)
  for (const g of [...wide].sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))) {
    if (g.count < WIDE_SMALL && zoom < WIDE_ALL_ZOOM) continue
    const mid = COUNTRY_MIDDLE[g.code]
    const home: [number, number] = mid ? [mid[0], mid[1]] : g.pin
    const base = { code: g.code, count: g.count, sev: g.sev, verified: g.verified }
    const at = place(home)
    if (!at) { out.push({ ...base, at: home, inView: false }); continue }
    const r = radius(g.count)
    let spot: ScreenSpot = at
    let where: [number, number] = home
    if (!free(at.x, at.y, r) && mid && mid[2] > 0) {
      // The room around the middle, on screen: how far a point that many degrees north of it is drawn
      const edge = place([mid[0], Math.min(85, mid[1] + mid[2])])
      const room = edge ? Math.hypot(edge.x - at.x, edge.y - at.y) * 0.9 : 0
      search: for (const share of [0.25, 0.5, 0.75, 1]) {
        const d = room * share
        if (d < 4) continue
        for (let k = 0; k < 12; k++) {
          const a = (k * Math.PI) / 6
          const x = at.x + d * Math.cos(a), y = at.y + d * Math.sin(a)
          if (!free(x, y, r)) continue
          const back = unplace({ x, y })
          if (!back) continue
          // off the edge of the globe a spot turns into some other place: only take one that comes back where it was
          const again = place(back)
          if (!again || Math.hypot(again.x - x, again.y - y) > 3) continue
          spot = { x, y }; where = back
          break search
        }
      }
    }
    if (spot === at && !free(at.x, at.y, r)) {
      // Nowhere free in its country: join the nearest story group it sits on, if it sits on one
      let host: Obstacle | null = null
      for (const o of obstacles) {
        if (o.id == null || Math.hypot(o.x - at.x, o.y - at.y) >= o.r + r + GAP) continue
        if (!host || Math.hypot(o.x - at.x, o.y - at.y) < Math.hypot(host.x - at.x, host.y - at.y)) host = o
      }
      if (host) { out.push({ ...base, at: home, inView: true, joinedTo: host.id }); continue }
    }
    taken.push({ x: spot.x, y: spot.y, r })
    out.push({ ...base, at: where, inView: true })
  }
  return out
}

/** The dashed ring a country's marker is drawn with (the groups of stories have a solid one), as an image */
export const WIDE_RING_PX = 15
export function drawWideRing(color: string, ratio = 2): ImageData | null {
  if (typeof document === 'undefined') return null
  const size = (WIDE_RING_PX + 5) * 2 * ratio
  const c = document.createElement('canvas')
  c.width = size; c.height = size
  const g = c.getContext('2d')
  if (!g) return null
  g.beginPath()
  g.arc(size / 2, size / 2, WIDE_RING_PX * ratio, 0, Math.PI * 2)
  g.fillStyle = 'rgba(11,18,32,0.88)'
  g.fill()
  g.setLineDash([4.2 * ratio, 2.6 * ratio])
  g.lineWidth = 2.2 * ratio
  g.strokeStyle = color
  g.stroke()
  return g.getImageData(0, 0, size, size)
}
