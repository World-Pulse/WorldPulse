/**
 * What the colours of the moving layers mean, for the map's legend (Dec 8, 2026; Devon: "let's keep improving!"):
 * the planes that are lit up, the ships by kind and the satellites by group, in the very colours they are drawn in
 * (lib/map-icons.ts PLANE_TIER_COLOR and SHIP_KIND_COLOR, lib/map-satellites.ts SAT_GROUP_COLOR), so the legend
 * can't drift from the map. Keyed by the layer's key in the Layers panel.
 */

import { PLANE_TIER_COLOR, SHIP_KIND_COLOR } from './map-icons'
import { SAT_GROUP_COLOR } from './map-satellites'

export interface LegendKind {
  label: string
  color: string
  /** Drawn only on the globe (the constellations' thousands are left off the flat map) */
  globeOnly?: true
}

export const LAYER_KINDS: Readonly<Record<string, readonly LegendKind[]>> = {
  aircraft: [
    { label: 'Airliner',          color: PLANE_TIER_COLOR[0] },
    { label: 'Military, gov’t',   color: PLANE_TIER_COLOR[2] },
    { label: 'Emergency',         color: PLANE_TIER_COLOR[3] },
  ],
  ships: [
    { label: 'Tanker',            color: SHIP_KIND_COLOR.tanker },
    { label: 'Cargo',             color: SHIP_KIND_COLOR.cargo },
    { label: 'Passenger',         color: SHIP_KIND_COLOR.passenger },
    { label: 'Fishing',           color: SHIP_KIND_COLOR.fishing },
    { label: 'Navy, coast guard', color: SHIP_KIND_COLOR.military },
    { label: 'Other',             color: SHIP_KIND_COLOR.other },
  ],
  satellites: [
    { label: 'Space station',     color: SAT_GROUP_COLOR.stations },
    { label: 'Navigation',        color: SAT_GROUP_COLOR.gnss },
    { label: 'Weather',           color: SAT_GROUP_COLOR.weather },
    { label: 'Earth observation', color: SAT_GROUP_COLOR.resource },
    { label: 'Military',          color: SAT_GROUP_COLOR.military },
    { label: 'Geostationary',     color: SAT_GROUP_COLOR.geo },
    { label: 'Starlink',          color: SAT_GROUP_COLOR.starlink, globeOnly: true },
    { label: 'OneWeb, Kuiper',    color: SAT_GROUP_COLOR.internet, globeOnly: true },
  ],
}

/** A line under a layer's colours, for what the colours don't say */
export const LAYER_NOTE: Readonly<Record<string, string>> = {
  ships: 'A dot: at anchor or tied up',
}

/** A layer's colours as the legend lists them: on the flat map, without the ones drawn only on the globe */
export function legendKinds(key: string, globe: boolean): readonly LegendKind[] {
  const kinds = LAYER_KINDS[key] ?? []
  return globe ? kinds : kinds.filter(k => !k.globeOnly)
}
