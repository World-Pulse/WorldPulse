/**
 * The 3D planes and ships, drawn with deck.gl inside the MapLibre map (Dec 1, 2026; lib/traffic-3d.ts has the shapes
 * and sizes). Loaded only when the map is tilted with the Aircraft or Ships layer on (components/map/useTraffic3D.ts),
 * so the flat map never downloads it. Drawn in the map's own frame (interleaved), so planes pass behind mountains
 * and buildings and the globe hides what is over the horizon.
 *
 *   - planes: airliner shapes at their altitude (heights scaled below zoom 8: lib/traffic-3d.ts heightScale),
 *     turned to their track, a thin line down to the ground under each, and a soft shadow where it would fall;
 *   - ships: hulls at sea level, turned to their heading, as long as they are when close in;
 *   - the picked plane's trail at the heights it flew;
 *   - satellites (the Satellites layer on) at their real height, the picked one with its next orbit and a line down to
 *     the place under it (Dec 1, 2026).
 */

import { MapboxOverlay } from '@deck.gl/mapbox'
import { LineLayer, PathLayer, ScatterplotLayer } from '@deck.gl/layers'
import { SimpleMeshLayer } from '@deck.gl/mesh-layers'
import type { PickingInfo } from '@deck.gl/core'
import {
  airlinerMesh, drawnHeight, hullMesh, metresPerPixel, planeColour, planeSpan, shipColour, shipLength, yawOf, FEET, heightScale,
} from '@/lib/traffic-3d'
import { placeNow, type ViewPlane } from '@/lib/map-aircraft'
import type { ViewShip } from '@/lib/map-ships-live'
import { SAT_GROUP_COLOR, orbitAhead, satellitesNow, type PreparedSats, type SatNow } from '@/lib/map-satellites'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMap = any

export interface Traffic3DData {
  planes:  readonly ViewPlane[]
  readAt:  number
  ships:   readonly ViewShip[]
  /** The picked plane's earlier positions: [lng, lat, feet or null, seconds] */
  trail?:  ReadonlyArray<[number, number, number | null, number]>
  trailOf?: string | null
  /** The Satellites layer's satellites (null: off), drawn at their real height, and the one picked (its orbit drawn) */
  sats?:   PreparedSats | null
  satPicked?: number | null
}

export interface Traffic3D {
  update(data: Traffic3DData): void
  /** Whether a plane, ship or satellite is drawn under a screen point */
  hits(x: number, y: number): boolean
  /** Draw again at the map's current zoom (sizes and heights follow it) */
  redraw(): void
  destroy(): void
}

/** How often satellites are placed again, and the picked one's orbit drawn again (ms) */
const SAT_EVERY_MS = 250
const ORBIT_EVERY_MS = 5_000
/** From this zoom every plane has its line to the ground (zoomed out, only the lit-up ones: a sky of lines is noise) */
const STALKS_ZOOM = 6
/**
 * How near a click must be to a plane or ship to pick it, in pixels: the same for the click itself and for keeping the
 * country's brief closed (hits), so a near miss never does nothing at all; a 3D plane can be a few pixels across
 */
export const PICK_RADIUS = 6
const AIRLINER = airlinerMesh()
const HULL = hullMesh()
/** '#a5b4fc' as [165, 180, 252] */
function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [226, 232, 240]
}
const mesh = (m: typeof AIRLINER) => ({ attributes: { positions: { value: m.positions, size: 3 }, normals: { value: m.normals, size: 3 } }, indices: { value: m.indices, size: 1 } })

export function createTraffic3D(map: AnyMap, onPick: (kind: 'plane' | 'ship' | 'sat', id: string, point: { x: number; y: number }) => void): Traffic3D {
  let data: Traffic3DData = { planes: [], readAt: 0, ships: [] }
  const overlay = new MapboxOverlay({ interleaved: true, layers: [], pickingRadius: PICK_RADIUS })
  map.addControl(overlay)

  // Satellites are worked out from their orbits: at most every SAT_EVERY_MS for all of them (the map redraws every
  // frame while zooming), the picked one's next orbit every ORBIT_EVERY_MS
  let satsKept: { of: PreparedSats | null; at: number; list: SatNow[] } = { of: null, at: 0, list: [] }
  let orbitKept: { of: PreparedSats | null; norad: number; at: number; path: Array<Array<[number, number, number]>> } = { of: null, norad: 0, at: 0, path: [] }
  const satsAt = (now: number): SatNow[] => {
    if (!data.sats) return []
    if (satsKept.of !== data.sats || now - satsKept.at >= SAT_EVERY_MS || now < satsKept.at) satsKept = { of: data.sats, at: now, list: satellitesNow(data.sats, new Date(now)) }
    return satsKept.list
  }
  const orbitOf = (norad: number, now: number) => {
    if (!data.sats) return []
    if (orbitKept.of !== data.sats || orbitKept.norad !== norad || now - orbitKept.at >= ORBIT_EVERY_MS || now < orbitKept.at) {
      orbitKept = { of: data.sats, norad, at: now, path: orbitAhead(data.sats, norad, new Date(now)) }
    }
    return orbitKept.path
  }

  const layers = () => {
    const zoom = map.getZoom()
    const lat = map.getCenter().lat
    const mpp = metresPerPixel(zoom, lat)
    const now = Date.now()
    const planes = data.planes
      .filter(p => p.alt !== 'ground' || zoom >= 9)
      .map(p => {
        const [lng, la] = placeNow(p, data.readAt, now)
        return { p, lng, lat: la, z: drawnHeight(p.alt, zoom), span: planeSpan(p.tier, mpp) }
      })
    type P = (typeof planes)[number]
    const ships = data.ships.map(s => ({ s, len: shipLength(s.len, mpp) }))
    type S = (typeof ships)[number]
    const k = heightScale(zoom)
    // satellites at their real height (not scaled like planes': 400 km up is already far above them)
    const sats = satsAt(now)
    const picked = data.sats && data.satPicked != null ? sats.find(x => x.norad === data.satPicked) : undefined
    const orbit = picked ? orbitOf(picked.norad, now) : []
    const trail = data.trail && data.trailOf ? data.planes.find(p => p.hex === data.trailOf) : undefined
    const trailPath = trail
      ? [...(data.trail ?? []).map(t => [t[0], t[1], (t[2] ?? 0) * FEET * k] as [number, number, number]),
         [...placeNow(trail, data.readAt, now), drawnHeight(trail.alt, zoom)] as [number, number, number]]
      : []
    return [
      new ScatterplotLayer<P>({
        id: 'traffic3d-shadows', data: planes, getPosition: d => [d.lng, d.lat, 0], getRadius: d => d.span * 0.22,
        getFillColor: [2, 6, 23, 90], radiusUnits: 'meters', updateTriggers: { getRadius: [zoom] },
      }),
      // a line down to the ground under each plane: under every one close in, under the lit-up ones zoomed out
      new LineLayer<P>({
        id: 'traffic3d-stalks', data: planes.filter(d => d.z > 0 && (zoom >= STALKS_ZOOM || d.p.tier >= 2)), getSourcePosition: d => [d.lng, d.lat, 0],
        getTargetPosition: d => [d.lng, d.lat, d.z], getColor: d => (d.p.tier >= 2 ? [245, 158, 11, 90] : [148, 163, 184, 55]), getWidth: 1,
        updateTriggers: { getTargetPosition: [zoom] },
      }),
      new SimpleMeshLayer<S>({
        id: 'traffic3d-ships', data: ships, mesh: mesh(HULL), getPosition: d => [d.s.lng, d.s.lat, 0],
        getOrientation: d => [0, yawOf(d.s.heading ?? d.s.cog), 0], getScale: d => [d.len, d.len, d.len],
        getColor: d => shipColour(d.s.kind), pickable: true,
        onClick: (info: PickingInfo<S>) => { if (info.object) onPick('ship', info.object.s.mmsi, { x: info.x, y: info.y }) },
        updateTriggers: { getScale: [zoom] },
      }),
      new SimpleMeshLayer<P>({
        id: 'traffic3d-planes', data: planes, mesh: mesh(AIRLINER), getPosition: d => [d.lng, d.lat, d.z],
        getOrientation: d => [0, yawOf(d.p.track), 0], getScale: d => [d.span, d.span, d.span],
        getColor: d => planeColour(d.p.tier), pickable: true,
        onClick: (info: PickingInfo<P>) => { if (info.object) onPick('plane', info.object.p.hex, { x: info.x, y: info.y }) },
        updateTriggers: { getPosition: [zoom, now], getScale: [zoom] },
      }),
      ...(trailPath.length >= 2
        ? [new PathLayer<{ path: Array<[number, number, number]> }>({
            id: 'traffic3d-trail', data: [{ path: trailPath }], getPath: d => d.path, getColor: [34, 211, 238, 220], getWidth: 2, widthUnits: 'pixels',
          })]
        : []),
      // the picked satellite: its next orbit, and a line down to the place under it
      ...(orbit.length > 0 && picked
        ? [new PathLayer<{ path: Array<[number, number, number]> }>({
            id: 'traffic3d-orbit', data: orbit.map(path => ({ path })), getPath: d => d.path,
            getColor: [...rgb(SAT_GROUP_COLOR[picked.group]), 200] as [number, number, number, number], getWidth: 1.5, widthUnits: 'pixels',
          }),
          new LineLayer<SatNow>({
            id: 'traffic3d-sat-stalk', data: [picked], getSourcePosition: d => [d.lng, d.lat, 0], getTargetPosition: d => [d.lng, d.lat, d.km * 1000],
            getColor: [...rgb(SAT_GROUP_COLOR[picked.group]), 110] as [number, number, number, number], getWidth: 1,
          })]
        : []),
      ...(sats.length > 0
        ? [new ScatterplotLayer<SatNow>({
            id: 'traffic3d-sats', data: sats, getPosition: d => [d.lng, d.lat, d.km * 1000],
            getRadius: d => (d.norad === data.satPicked ? 6 : d.group === 'stations' ? 5 : 3), radiusUnits: 'pixels', billboard: true,
            getFillColor: d => [...rgb(SAT_GROUP_COLOR[d.group]), 235] as [number, number, number, number],
            stroked: true, getLineColor: [2, 6, 23, 200], lineWidthUnits: 'pixels', getLineWidth: 1, pickable: true,
            onClick: (info: PickingInfo<SatNow>) => { if (info.object) onPick('sat', String(info.object.norad), { x: info.x, y: info.y }) },
            updateTriggers: { getPosition: [now], getRadius: [data.satPicked] },
          })]
        : []),
    ]
  }

  const redraw = () => { try { overlay.setProps({ layers: layers() }) } catch (e) { console.warn('[map] 3D draw failed:', e) } }
  // sizes and heights follow the zoom as it changes, at most once a frame
  let frame = 0
  const onZoom = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; redraw() }) }
  map.on('zoom', onZoom)

  return {
    update(next) { data = next; redraw() },
    hits(x, y) {
      try { return !!overlay.pickObject({ x, y, radius: PICK_RADIUS, layerIds: ['traffic3d-planes', 'traffic3d-ships', 'traffic3d-sats'] }) } catch { return false }
    },
    redraw,
    destroy() {
      map.off('zoom', onZoom)
      if (frame) cancelAnimationFrame(frame)
      try { map.removeControl(overlay) } catch { /* already gone */ }
      try { overlay.finalize() } catch { /* already gone */ }
    },
  }
}
