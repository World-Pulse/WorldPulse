/**
 * A rough line by sea from a ship to the port it says it is bound for (Dec 9, 2026; Devon, Dec 8: "POL to POD line
 * showing a rough routing line"). AIS gives a ship's destination as its crew typed it: a UN/LOCODE ("SGSIN",
 * "SG SIN"), a name ("ROTTERDAM"), often with more ("SGSIN PEBGA", "ESALG>MAPTM", "FUJAIRAH ANCH"). It is read as a
 * port from Wikidata's places with a UN/LOCODE (lib/sea-routes-data.ts, made by scripts/sea-routes/); a name that
 * several ports share is the one nearest the ship by sea. AIS says nothing of the port a ship left.
 *
 * The line: the ship, then the points of the sea-route graph on the shortest way by sea from the point nearest the
 * ship to the point the port reaches the sea by, then the port; each leg along the great circle. Rough: the graph
 * keeps to open water between its points, not to the shipping lanes.
 */

import { PORT_LINES, PORT_NAME_LINES, SEA_EDGES, SEA_POINTS } from './sea-routes-data'

export interface SeaPort {
  /** Its UN/LOCODE */
  code: string
  /** Its name in English, as Wikidata gives it (null when it has none) */
  name: string | null
  lat: number
  lng: number
}

export interface SeaRoute {
  to: SeaPort
  /** [lng, lat] from the ship to the port; longitudes run on across the date line (179 then 181) */
  line: Array<[number, number]>
  /** About how far by sea, along the line */
  km: number
}

interface Tables {
  ports: Map<string, { lat: number; lng: number; point: number; name: string | null }>
  names: Map<string, string[]>
  /** Each point's neighbours with the distance to them (km) */
  near: Array<Array<[number, number]>>
}

let tables: Tables | null = null

/** The tables, read from the data file the first time a ship's line is asked for */
function load(): Tables {
  if (tables) return tables
  const ports = new Map<string, { lat: number; lng: number; point: number; name: string | null }>()
  for (const line of PORT_LINES.split('\n')) {
    const [code, lat, lng, point, ...name] = line.split(' ')
    if (!code || lat === undefined || lng === undefined || point === undefined) continue
    ports.set(code, { lat: Number(lat), lng: Number(lng), point: Number(point), name: name.join(' ') || null })
  }
  const names = new Map<string, string[]>()
  for (const line of PORT_NAME_LINES.split('\n')) {
    const bar = line.indexOf('|')
    if (bar > 0) names.set(line.slice(0, bar), line.slice(bar + 1).split(' '))
  }
  const near: Array<Array<[number, number]>> = SEA_POINTS.map(() => [])
  for (const [a, b] of SEA_EDGES) {
    const d = kmBetween(at(a), at(b))
    near[a]!.push([b, d])
    near[b]!.push([a, d])
  }
  tables = { ports, names, near }
  return tables
}

const at = (i: number) => ({ lat: SEA_POINTS[i]![0], lng: SEA_POINTS[i]![1] })

export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Destinations that name no port */
const NO_PORT = /^(FOR ORDERS?|ORDERS?|TBA|TBN|N ?A|NONE|NIL|UNKNOWN|FISHING|FISHING GROUND|AT SEA|SEA|HIGH SEA|OFFSHORE|PATROL|S?E?A? ?TRIALS|CLASS B|SAR|TRAINING|WORKING|STAND ?BY|DRIFTING|WAITING|ANCHORAGE)$/
/** Words around a port's name that aren't part of it: "FUJAIRAH ANCH", "SINGAPORE OPL", "ROTTERDAM PILOT" */
const AROUND = /\b(ANCH|ANCHORAGE|OPL|ROADS|RADA|PILOT|PS|PBG|BERTH|TERMINAL|OFF|FOR|BUNKER|BUNKERING|BUNKERS|INNER|OUTER|AREA|ZONE|STS)\b/g

/** First words that, left alone, name no port ("NORTH" of "NORTH SEA", "PACIFIC" of "PACIFIC OCEAN") */
const GENERIC = /^(NORTH|SOUTH|EAST|WEST|NORTHERN|SOUTHERN|EASTERN|WESTERN|CENTRAL|UPPER|LOWER|NEW|OLD|GREAT|LITTLE|PACIFIC|ATLANTIC|INDIAN|ARCTIC|SEA|OCEAN|GULF|BAY|CHANNEL|CANAL|RIVER|ISLAND|ISLANDS|CAPE|LAKE|PORT|SAN|SANTA|SAINT|ST)$/

/**
 * Destinations crews type that are neither a port's code nor its name (Dec 9, 2026, from the ships on the live map):
 * Singapore's anchorages (Eastern and Western Petroleum, Bunkering and Working, typed by ships in the Singapore Strait),
 * and the canals, whichever end is nearer by sea
 */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  AEPA: ['SGSIN'], AEPB: ['SGSIN'], AEPBC: ['SGSIN'], AEPC: ['SGSIN'], AEBA: ['SGSIN'], AEBB: ['SGSIN'], AEBC: ['SGSIN'],
  AEW: ['SGSIN'], AWW: ['SGSIN'], PEBGA: ['SGSIN'], PEBGB: ['SGSIN'], PEBGC: ['SGSIN'], SGP: ['SGSIN'],
  'PANAMA CANAL': ['PACTB', 'PABLB'], 'SUEZ CANAL': ['EGPSD', 'EGSUZ'], 'KIEL CANAL': ['DEKEL', 'DEBRB'],
}

/**
 * The ports a destination may mean, best first: the UN/LOCODEs in it ("SGSIN", "SG SIN"; after ">" the part after
 * it, "ESALG>MAPTM" being from Algeciras to Tanger Med), else the longest run of its first words that is a port's
 * name, with the words around a name ("ANCH", "OPL"...) left out when the whole of it isn't one
 */
export function destinationCodes(dest: string | null | undefined): string[] {
  if (!dest) return []
  const { ports, names } = load()
  const upper = dest.normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase()
  // "from - to": the last (Dec 9, 2026: "SG SIN - CN JIN" read as Singapore, where the ship was). A dash with spaces
  // round it, or TO, between names or codes ("ROTTERDAM - HAMBURG", "SG SIN - CN JIN"); a dash alone only between
  // codes ("SGSIN-CNJIN"), as names have dashes of their own ("PORT-SAID")
  if (!upper.includes('>')) {
    const spaced = upper.split(/\s+[-\u2013]\s+|\s+TO\s+/).map(x => x.trim()).filter(Boolean)
    const tight = upper.split(/[-\u2013]/).map(x => x.trim()).filter(Boolean)
    const legs = spaced.length > 1 ? spaced : tight.length > 1 && tight.every(x => /^[A-Z]{2} ?[A-Z0-9]{3}$/.test(x)) ? tight : []
    // (where the first reads as a port, the last is the way's end: one we don't know gives no line, not the first)
    if (legs.length > 1 && destinationCodes(legs[0]).length) return destinationCodes(legs[legs.length - 1])
  }
  let s = upper.replace(/[^A-Z0-9>/ ]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (s.includes('>')) s = s.split('>').filter(x => x.trim()).pop()?.trim() ?? ''
  if (!s || NO_PORT.test(s)) return []
  const known = (cs: readonly string[]) => cs.filter(c => ports.has(c))
  if (ALIASES[s]) return known(ALIASES[s]!)
  const words = s.replace(/\//g, ' ').split(' ').filter(Boolean)
  const codes: string[] = []
  for (let k = 0; k < words.length; k++) {
    const w = words[k]!
    const next = words[k + 1]
    if (w.length === 5 && ports.has(w)) codes.push(w)
    else if (w.length === 2 && next?.length === 3 && ports.has(w + next)) codes.push(w + next)
    // "CTB PA": the country after the place
    else if (w.length === 3 && next?.length === 2 && ports.has(next + w)) codes.push(next + w)
    else if (ALIASES[w]) codes.push(...known(ALIASES[w]!))
  }
  if (codes.length) return [...new Set(codes)]
  // a sea or an ocean is no port ("PACIFIC OCEAN", "RED SEA")
  if (/ (OCEAN|SEA)$/.test(s)) return []
  for (const ws of [words, s.replace(/\//g, ' ').replace(AROUND, ' ').split(' ').filter(Boolean)]) {
    for (let n = ws.length; n > 0; n--) {
      const name = ws.slice(0, n).join(' ')
      // (the first word alone is a port's name only when it says more than a direction or a kind of water)
      if (n < ws.length && n === 1 && GENERIC.test(name)) break
      const found = names.get(name)
      if (found) return known(found)
    }
  }
  return []
}

/** The shortest ways by sea from one of the graph's points to all the others */
function waysFrom(start: number): { dist: number[]; prev: number[] } {
  const { near } = load()
  const dist = SEA_POINTS.map(() => Infinity)
  const prev = SEA_POINTS.map(() => -1)
  const done = SEA_POINTS.map(() => false)
  dist[start] = 0
  // (under 400 points: the nearest not yet done, found by looking, is quick enough)
  for (;;) {
    let u = -1
    for (let i = 0; i < dist.length; i++) if (!done[i] && dist[i]! < Infinity && (u < 0 || dist[i]! < dist[u]!)) u = i
    if (u < 0) break
    done[u] = true
    for (const [v, d] of near[u]!) {
      if (dist[u]! + d < dist[v]!) { dist[v] = dist[u]! + d; prev[v] = u }
    }
  }
  return { dist, prev }
}

/** Points along the great circle from a to b, no more than about `stepKm` apart (b included, a not) */
function greatCircle(a: { lat: number; lng: number }, b: { lat: number; lng: number }, stepKm = 150): Array<{ lat: number; lng: number }> {
  const r = (x: number) => (x * Math.PI) / 180
  const deg = (x: number) => (x * 180) / Math.PI
  const d = kmBetween(a, b) / 6371
  const n = Math.max(1, Math.ceil((d * 6371) / stepKm))
  if (!(d > 0)) return [b]
  const out: Array<{ lat: number; lng: number }> = []
  for (let i = 1; i <= n; i++) {
    const f = i / n
    const A = Math.sin((1 - f) * d) / Math.sin(d)
    const B = Math.sin(f * d) / Math.sin(d)
    const x = A * Math.cos(r(a.lat)) * Math.cos(r(a.lng)) + B * Math.cos(r(b.lat)) * Math.cos(r(b.lng))
    const y = A * Math.cos(r(a.lat)) * Math.sin(r(a.lng)) + B * Math.cos(r(b.lat)) * Math.sin(r(b.lng))
    const z = A * Math.sin(r(a.lat)) + B * Math.sin(r(b.lat))
    out.push({ lat: deg(Math.atan2(z, Math.hypot(x, y))), lng: deg(Math.atan2(y, x)) })
  }
  return out
}

/** Close to its port already: a straight line */
const ARRIVING_KM = 30

/** The rough line by sea from a ship to the port its destination names, or null when it names none known */
export function seaRoute(dest: string | null | undefined, ship: { lat: number; lng: number }): SeaRoute | null {
  const codes = destinationCodes(dest)
  if (!codes.length || !Number.isFinite(ship.lat) || !Number.isFinite(ship.lng)) return null
  const { ports } = load()
  let start = 0
  for (let i = 1; i < SEA_POINTS.length; i++) if (kmBetween(ship, at(i)) < kmBetween(ship, at(start))) start = i
  const { dist, prev } = waysFrom(start)
  // the port by sea nearest the ship, when the destination may mean several
  let code = codes[0]!
  let best = Infinity
  for (const c of codes) {
    const p = ports.get(c)!
    const total = Math.min(dist[p.point]! + kmBetween(at(p.point), p), kmBetween(ship, p) <= ARRIVING_KM ? 0 : Infinity)
    if (total < best) { best = total; code = c }
  }
  const port = ports.get(code)!
  const stops: Array<{ lat: number; lng: number }> = [ship]
  if (kmBetween(ship, port) > ARRIVING_KM) {
    const path: number[] = []
    for (let u = port.point; u >= 0; u = u === start ? -1 : prev[u]!) path.unshift(u)
    if (path[0] !== start) return null
    stops.push(...path.map(at))
  }
  stops.push(port)
  const line: Array<[number, number]> = [[round(ship.lng), round(ship.lat)]]
  let km = 0
  for (let i = 1; i < stops.length; i++) {
    km += kmBetween(stops[i - 1]!, stops[i]!)
    for (const p of greatCircle(stops[i - 1]!, stops[i]!)) {
      // across the date line the longitude runs on (179, 181) so the map draws one line, not one round the world
      let lng = p.lng
      const last = line[line.length - 1]![0]
      while (lng - last > 180) lng -= 360
      while (lng - last < -180) lng += 360
      line.push([round(lng), round(p.lat)])
    }
  }
  return { to: { code, name: port.name, lat: port.lat, lng: port.lng }, line, km: Math.round(km) }
}

const round = (x: number) => Math.round(x * 1000) / 1000
