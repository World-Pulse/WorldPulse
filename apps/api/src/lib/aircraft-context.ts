/**
 * What matters about a plane (Dec 1, 2026; the map's "all planes, with what matters lit up"): most planes in the sky
 * are airliners on schedule, drawn small and quiet. The ones news is made of are lit up, each with a plain reason:
 *
 *   3  an emergency squawk (7700 emergency, 7600 radio failure, 7500 hijack)
 *   2  military and government aircraft, named by what they do when their type says (tanker, early warning,
 *      surveillance, bomber, fighter, transport, head-of-state flight)
 *   1  the big ones: wide-bodies and heavy freighters
 *   0  everything else
 *
 * From adsb.lol's own fields only (type code, description, operator, call sign, emitter category); nothing is guessed
 * from where a plane is.
 */

export type AircraftTier = 0 | 1 | 2 | 3

export interface AircraftFacts {
  type:      string | null
  desc:      string | null
  operator:  string | null
  callsign:  string | null
  category:  string | null
  military:  boolean
  emergency: string | null
  squawk:    string | null
}

/** Wide-bodies and heavy freighters (ICAO type designators) */
export const HEAVY_TYPES = new Set([
  'A306', 'A30B', 'A310', 'A332', 'A333', 'A337', 'A338', 'A339', 'A342', 'A343', 'A345', 'A346', 'A359', 'A35K', 'A388',
  'B741', 'B742', 'B743', 'B744', 'B748', 'B74S', 'B762', 'B763', 'B764', 'B772', 'B773', 'B77L', 'B77W', 'B778', 'B779',
  'B788', 'B789', 'B78X', 'DC10', 'MD11', 'IL96', 'A124', 'A225', 'C5M', 'C17', 'IL76', 'A400',
])

/** What a military plane does, by its type code, then by words in its description (the first that matches) */
const MISSIONS: Array<{ why: string; types: string[]; words: RegExp }> = [
  { why: 'Air-refuelling tanker', types: ['K35R', 'K35E', 'K35A', 'KC10', 'KC46', 'K46'],
    words: /\btanker\b|stratotanker|pegasus|extender|\bMRTT\b|multi.?role tanker|voyager|\bKC-?\d{2,3}/i },
  { why: 'Airborne early warning', types: ['E3TF', 'E3CF', 'E767', 'E2', 'E7WT'],
    words: /sentry|hawkeye|wedgetail|awacs|\bAEW|early warning|globaleye|erieye/i },
  { why: 'Surveillance', types: ['R135', 'P8', 'P3', 'EP3', 'U2', 'Q4', 'Q9', 'RQ4', 'MQ9', 'E6', 'E8', 'P1'],
    words: /poseidon|orion|rivet joint|RC-135|global hawk|reaper|triton|dragon lady|\bU-2\b|mercury|JSTARS|sentinel|artemis|airseeker|cobra ball|combat sent|EP-3|maritime patrol/i },
  { why: 'Bomber', types: ['B52', 'B1', 'B2', 'TU95', 'T160', 'TU22', 'H6'],
    words: /bomber|stratofortress|\blancer\b|\bspirit\b|blackjack|backfire/i },
  { why: 'Fighter jet', types: ['F15', 'F16', 'F18', 'F18S', 'F22', 'F35', 'EUFI', 'RFAL', 'GRIF', 'TOR', 'F4', 'MG29', 'SU27', 'SU30', 'SU35', 'J10'],
    words: /fighting falcon|\bF-1[568]\b|\bF-22\b|\bF-35\b|F\/A-18|super hornet|raptor|eurofighter|typhoon|rafale|gripen|tornado|\bSu-(2[7-9]|3[0-5])\b|\bMiG-(29|31|35)\b/i },
  { why: 'Military transport', types: ['C17', 'C5M', 'A400', 'IL76', 'A124', 'C30J', 'C130', 'AN12', 'Y20', 'C2', 'KC39', 'C27J', 'CN35', 'C295'],
    words: /globemaster|galaxy|\batlas\b|hercules|candid|ruslan|spartan|military transport/i },
  { why: 'Military helicopter', types: ['H60', 'H47', 'H64', 'V22', 'S70', 'NH90', 'EH10', 'H53', 'MI8', 'MI24'],
    words: /black hawk|chinook|apache|seahawk|osprey|\bNH90\b|merlin|\bhelicopter\b/i },
]

/** Head-of-state and government flights: call signs and operators that say so */
const GOVERNMENT_CALLSIGN = /^(SAM\d|AF1|AF2|EXEC\d|VENUS\d|SPAR\d|CFC0\d|ASY\d|GAF6[0-9]|KRF\d|UKN\d)/
const GOVERNMENT_OPERATOR = /government|ministry|presiden|royal flight|head of state|prime minister|\bstate of\b|federal office|bundesministerium/i

export const EMERGENCY_WHY: Record<string, string> = {
  Emergency:       'Emergency (squawk 7700)',
  'Radio failure': 'Radio failure (squawk 7600)',
  Hijack:          'Hijack code (squawk 7500)',
}

/** What a military plane does, when its type says; else null */
export function missionOf(a: Pick<AircraftFacts, 'type' | 'desc'>): string | null {
  const type = (a.type ?? '').toUpperCase()
  for (const m of MISSIONS) if (type && m.types.includes(type)) return m.why
  const desc = a.desc ?? ''
  for (const m of MISSIONS) if (desc && m.words.test(desc)) return m.why
  return null
}

export function isGovernment(a: Pick<AircraftFacts, 'callsign' | 'operator' | 'type'>): boolean {
  return (a.type ?? '').toUpperCase() === 'VC25' || GOVERNMENT_CALLSIGN.test((a.callsign ?? '').trim().toUpperCase()) || GOVERNMENT_OPERATOR.test(a.operator ?? '')
}

export function isHeavy(a: Pick<AircraftFacts, 'type' | 'category'>): boolean {
  return a.category === 'A5' || HEAVY_TYPES.has((a.type ?? '').toUpperCase())
}

/** How lit up a plane is, and why in a few words (null for the quiet ones) */
export function aircraftContext(a: AircraftFacts): { tier: AircraftTier; why: string | null } {
  if (a.emergency) return { tier: 3, why: EMERGENCY_WHY[a.emergency] ?? a.emergency }
  if (isGovernment(a)) return { tier: 2, why: 'Government or head-of-state flight' }
  if (a.military) return { tier: 2, why: missionOf(a) ?? 'Military aircraft' }
  if (isHeavy(a)) return { tier: 1, why: null }
  return { tier: 0, why: null }
}

/** For showing the right planes when the map can't show them all: lit-up ones first, then the big ones, airborne before parked */
export function aircraftRank(tier: AircraftTier, onGround: boolean): number {
  return tier * 100 + (onGround ? 0 : 10)
}
