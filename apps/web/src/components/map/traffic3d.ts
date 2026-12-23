/**
 * The 3D planes, ships and satellites, drawn with deck.gl inside the MapLibre map (Dec 1, 2026; lib/traffic-3d.ts has
 * the shapes and sizes). Loaded only when it's needed (components/map/useTraffic3D.ts): the map tilted with the
 * Aircraft or Ships layer on, or the Satellites layer on at all, so a flat map without them never downloads it.
 * Drawn in the map's own frame (interleaved), so planes pass behind mountains and buildings and the globe hides what
 * is over the horizon.
 *
 *   - planes: zoomed out, glowing dots at their altitude; from PLANE_SHAPES_ZOOM, airliner shapes (heights scaled below
 *     zoom 8: lib/traffic-3d.ts heightScale), turned to their track, a thin line down to the ground under each, and a
 *     soft shadow where it would fall;
 *   - ships: below SHIP_HULLS_ZOOM, the flat map's slim hulls lying on the water (a dot when resting); closer in, 3D
 *     hulls at sea level, as long as they are;
 *   - the picked plane's trail at the heights it flew;
 *   - satellites at their real height, tilted or not (Dec 8, 2026): the constellations as a shell of small dots, the
 *     rest brighter with a glow, the space stations named with their orbit drawn, the picked one with its next orbit
 *     and a line down to the place under it.
 */

import { MapboxOverlay } from '@deck.gl/mapbox'
import { LineLayer, PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers'
import { SimpleMeshLayer } from '@deck.gl/mesh-layers'
import type { PickingInfo } from '@deck.gl/core'
import {
  airlinerMesh, drawnHeight, hexRgb, hullMesh, metresPerPixel, planeColour, planeSpan, restMesh, shipColour, shipLength, vesselMesh, yawOf, FEET,
  heightScale, PLANE_SHAPES_ZOOM, SHIP_HULLS_ZOOM,
} from '@/lib/traffic-3d'
import { placeNow, type ViewPlane } from '@/lib/map-aircraft'
import { shipResting, shipRotation, type ViewShip } from '@/lib/map-ships-live'
import { DENSE_GROUPS, SAT_GROUP_COLOR, orbitAhead, satellitesNow, type PreparedSats, type SatNow } from '@/lib/map-satellites'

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

/**
 * How often satellites are placed again (ms): four times a second for a few hundred, once a second for the thousands of
 * the constellations (10,000 take about 20 ms; in a second a low satellite moves 7.6 km, under a pixel zoomed out)
 */
export function satEveryMs(count: number): number {
  return count > 1500 ? 1_000 : 250
}
/**
 * The constellations' thousands are placed every 3 seconds: under a pixel of movement zoomed out, and the main thread
 * spared 8,000 orbits a second on a phone (Dec 8, 2026)
 */
export const DENSE_EVERY_MS = 3_000
const ORBIT_EVERY_MS = 5_000
/** The space stations named on the map, with their orbit drawn: the ISS and China's Tiangong */
const STATIONS: Record<number, string> = { 25544: 'ISS', 48274: 'Tiangong' }
/** From this zoom every plane has its line to the ground (zoomed out, only the lit-up ones: a sky of lines is noise) */
const STALKS_ZOOM = 6
/**
 * How near a click must be to a plane or ship to pick it, in pixels: the same for the click itself and for keeping the
 * country's brief closed (hits), so a near miss never does nothing at all; a 3D plane can be a few pixels across
 */
export const PICK_RADIUS = 6
const AIRLINER = airlinerMesh()
const HULL = hullMesh()
const VESSEL = vesselMesh()
const REST = restMesh()
const PICKABLE = ['traffic3d-planes', 'traffic3d-plane-dots', 'traffic3d-ships', 'traffic3d-ship-icons', 'traffic3d-ship-rest', 'traffic3d-sats']

/** Light that adds up where dots overlap, so a crowd of satellites glows; nothing written to the depth buffer */
const GLOW = {
  depthWriteEnabled: false, blend: true,
  blendColorOperation: 'add', blendColorSrcFactor: 'src-alpha', blendColorDstFactor: 'one',
  blendAlphaOperation: 'add', blendAlphaSrcFactor: 'one', blendAlphaDstFactor: 'one-minus-src-alpha',
} as const

const mesh = (m: typeof AIRLINER) => ({ attributes: { positions: { value: m.positions, size: 3 }, normals: { value: m.normals, size: 3 } }, indices: { value: m.indices, size: 1 } })

export function createTraffic3D(map: AnyMap, onPick: (kind: 'plane' | 'ship' | 'sat', id: string, point: { x: number; y: number }) => void): Traffic3D {
  let data: Traffic3DData = { planes: [], readAt: 0, ships: [] }
  const overlay = new MapboxOverlay({ interleaved: true, layers: [], pickingRadius: PICK_RADIUS })
  map.addControl(overlay)

  // Satellites are worked out from their orbits (the map redraws every frame while zooming): the few hundred of the
  // five groups at most every satEveryMs, the constellations' thousands every DENSE_EVERY_MS; each station's and the
  // picked one's next orbit every ORBIT_EVERY_MS
  let groupsOf: { of: PreparedSats | null; n: number; dense: PreparedSats | null; main: PreparedSats | null } = { of: null, n: 0, dense: null, main: null }
  const mainKept: { of: PreparedSats | null; at: number; list: SatNow[]; stations: SatNow[] } = { of: null, at: 0, list: [], stations: [] }
  const denseKept: { of: PreparedSats | null; at: number; list: SatNow[] } = { of: null, at: 0, list: [] }
  const orbitsKept = new Map<number, { of: PreparedSats | null; at: number; path: Array<Array<[number, number, number]>> }>()
  /** The satellites split once into the constellations and the rest (again when the constellations have come) */
  const groups = () => {
    const sats = data.sats
    if (!sats) return null
    if (groupsOf.of !== sats || groupsOf.n !== sats.sats.length) {
      groupsOf = {
        of: sats, n: sats.sats.length,
        dense: { lib: sats.lib, sats: sats.sats.filter(s => DENSE_GROUPS.has(s.group)) },
        main: { lib: sats.lib, sats: sats.sats.filter(s => !DENSE_GROUPS.has(s.group)) },
      }
    }
    return groupsOf
  }
  /** Where a set of satellites is now: placed again when it's due (deck.gl sees a new list, and only then) */
  const placed = <K extends { of: PreparedSats | null; at: number; list: SatNow[] }>(kept: K, of: PreparedSats, every: number, now: number): boolean => {
    if (kept.of === of && now - kept.at < every && now >= kept.at) return false
    kept.of = of
    kept.at = now
    kept.list = satellitesNow(of, new Date(now))
    return true
  }
  const orbitOf = (norad: number, now: number) => {
    if (!data.sats) return []
    const kept = orbitsKept.get(norad)
    if (kept && kept.of === data.sats && now - kept.at < ORBIT_EVERY_MS && now >= kept.at) return kept.path
    const path = orbitAhead(data.sats, norad, new Date(now))
    orbitsKept.set(norad, { of: data.sats, at: now, path })
    return path
  }

  const layers = () => {
    const zoom = map.getZoom()
    const lat = map.getCenter().lat
    const mpp = metresPerPixel(zoom, lat)
    const now = Date.now()
    const shapes = zoom >= PLANE_SHAPES_ZOOM
    const hulls = zoom >= SHIP_HULLS_ZOOM
    const planes = data.planes
      .filter(p => p.alt !== 'ground' || zoom >= 9)
      .map(p => {
        const [lng, la] = placeNow(p, data.readAt, now)
        return { p, lng, lat: la, z: drawnHeight(p.alt, zoom), span: planeSpan(p.tier, mpp) }
      })
    type P = (typeof planes)[number]
    const ships = data.ships.map(s => ({ s, len: shipLength(s.len, mpp), resting: shipResting(s.sog, s.nav) }))
    type S = (typeof ships)[number]
    const k = heightScale(zoom)
    // satellites at their real height (not scaled like planes': 400 km up is already far above them)
    const g = groups()
    if (g?.main && placed(mainKept, g.main, satEveryMs(g.main.sats.length), now)) mainKept.stations = mainKept.list.filter(d => STATIONS[d.norad])
    if (g?.dense) placed(denseKept, g.dense, DENSE_EVERY_MS, now)
    const main = g ? mainKept.list : [], dense = g ? denseKept.list : [], stations = g ? mainKept.stations : []
    const picked = data.sats && data.satPicked != null ? (main.find(x => x.norad === data.satPicked) ?? dense.find(x => x.norad === data.satPicked)) : undefined
    const orbits = [
      ...stations.filter(s => s.norad !== picked?.norad).map(s => ({ path: orbitOf(s.norad, now), picked: false, group: s.group })),
      ...(picked ? [{ path: orbitOf(picked.norad, now), picked: true, group: picked.group }] : []),
    ].flatMap(o => o.path.map(path => ({ path, picked: o.picked, group: o.group })))
    const trail = data.trail && data.trailOf ? data.planes.find(p => p.hex === data.trailOf) : undefined
    const trailPath = trail
      ? [...(data.trail ?? []).map(t => [t[0], t[1], (t[2] ?? 0) * FEET * k] as [number, number, number]),
         [...placeNow(trail, data.readAt, now), drawnHeight(trail.alt, zoom)] as [number, number, number]]
      : []
    const pickPlane = (info: PickingInfo<P>) => { if (info.object) onPick('plane', info.object.p.hex, { x: info.x, y: info.y }) }
    const pickShip = (info: PickingInfo<S>) => { if (info.object) onPick('ship', info.object.s.mmsi, { x: info.x, y: info.y }) }
    const pickSat = (info: PickingInfo<SatNow>) => { if (info.object) onPick('sat', String(info.object.norad), { x: info.x, y: info.y }) }
    const satRgb = (d: SatNow) => hexRgb(SAT_GROUP_COLOR[d.group])
    return [
      ...(shapes
        ? [new ScatterplotLayer<P>({
            id: 'traffic3d-shadows', data: planes, getPosition: d => [d.lng, d.lat, 0], getRadius: d => d.span * 0.22,
            getFillColor: [2, 6, 23, 90], radiusUnits: 'meters', updateTriggers: { getRadius: [zoom] },
          })]
        : []),
      // a line down to the ground under each plane: under every one close in, under the lit-up ones zoomed out
      new LineLayer<P>({
        id: 'traffic3d-stalks', data: planes.filter(d => d.z > 0 && (zoom >= STALKS_ZOOM || d.p.tier >= 2)), getSourcePosition: d => [d.lng, d.lat, 0],
        getTargetPosition: d => [d.lng, d.lat, d.z], getColor: d => (d.p.tier >= 2 ? [251, 191, 36, 90] : [148, 163, 184, 55]), getWidth: 1,
        updateTriggers: { getTargetPosition: [zoom] },
      }),
      // ships: the flat map's hulls on the water zoomed out, 3D hulls close in
      ...(hulls
        ? [new SimpleMeshLayer<S>({
            id: 'traffic3d-ships', data: ships, mesh: mesh(HULL), getPosition: d => [d.s.lng, d.s.lat, 0],
            getOrientation: d => [0, yawOf(d.s.heading ?? d.s.cog), 0], getScale: d => [d.len, d.len, d.len],
            getColor: d => shipColour(d.s.kind), pickable: true, onClick: pickShip,
            updateTriggers: { getScale: [zoom] },
          })]
        : [new SimpleMeshLayer<S>({
            id: 'traffic3d-ship-icons', data: ships.filter(d => !d.resting), mesh: mesh(VESSEL),
            // a pixel and a half above the water: lying on it exactly, the globe's own surface hides them
            getPosition: d => [d.s.lng, d.s.lat, mpp * 1.5], getOrientation: d => [0, yawOf(shipRotation(d.s.heading, d.s.cog)), 0],
            getScale: d => { const px = (d.s.len ?? 0) >= 200 ? 17 : (d.s.len ?? 0) >= 100 ? 15 : 13; return [px * mpp, px * mpp, px * mpp] },
            getColor: d => { const c = shipColour(d.s.kind); return [c[0], c[1], c[2], d.s.kind === 'other' ? 210 : 255] },
            pickable: true, onClick: pickShip, updateTriggers: { getPosition: [zoom], getScale: [zoom] },
          }),
          new SimpleMeshLayer<S>({
            id: 'traffic3d-ship-rest', data: ships.filter(d => d.resting), mesh: mesh(REST),
            getPosition: d => [d.s.lng, d.s.lat, mpp * 1.5], getScale: [8 * mpp, 8 * mpp, 8 * mpp],
            getColor: d => { const c = shipColour(d.s.kind); return [c[0], c[1], c[2], 190] },
            pickable: true, onClick: pickShip, updateTriggers: { getPosition: [zoom], getScale: [zoom] },
          })]),
      // planes: glowing dots at their height zoomed out, airliner shapes close in
      ...(shapes
        ? [new SimpleMeshLayer<P>({
            id: 'traffic3d-planes', data: planes, mesh: mesh(AIRLINER), getPosition: d => [d.lng, d.lat, d.z],
            getOrientation: d => [0, yawOf(d.p.track), 0], getScale: d => [d.span, d.span, d.span],
            getColor: d => planeColour(d.p.tier), pickable: true, onClick: pickPlane,
            updateTriggers: { getPosition: [zoom, now], getScale: [zoom] },
          })]
        : [new ScatterplotLayer<P>({
            id: 'traffic3d-plane-glow', data: planes.filter(d => d.p.tier >= 2), getPosition: d => [d.lng, d.lat, d.z],
            getRadius: 7, radiusUnits: 'pixels', billboard: true, getFillColor: d => [...planeColour(d.p.tier).slice(0, 3), 70] as [number, number, number, number],
            parameters: GLOW, updateTriggers: { getPosition: [zoom, now] },
          }),
          new ScatterplotLayer<P>({
            id: 'traffic3d-plane-dots', data: planes, getPosition: d => [d.lng, d.lat, d.z],
            getRadius: d => (d.p.tier >= 2 ? 2.6 : 1.7), radiusUnits: 'pixels', billboard: true,
            getFillColor: d => [...planeColour(d.p.tier).slice(0, 3), d.p.tier >= 2 ? 255 : 210] as [number, number, number, number],
            pickable: true, onClick: pickPlane, updateTriggers: { getPosition: [zoom, now] },
          })]),
      ...(trailPath.length >= 2
        ? [new PathLayer<{ path: Array<[number, number, number]> }>({
            id: 'traffic3d-trail', data: [{ path: trailPath }], getPath: d => d.path, getColor: [34, 211, 238, 220], getWidth: 2, widthUnits: 'pixels',
          })]
        : []),
      // the stations' orbits, faint; the picked satellite's next orbit, bright, and a line down to the place under it
      ...(orbits.length > 0
        ? [new PathLayer<(typeof orbits)[number]>({
            id: 'traffic3d-orbit', data: orbits, getPath: d => d.path,
            getColor: d => [...hexRgb(SAT_GROUP_COLOR[d.group]), d.picked ? 210 : 70] as [number, number, number, number],
            getWidth: d => (d.picked ? 1.6 : 1), widthUnits: 'pixels',
          })]
        : []),
      ...(picked
        ? [new LineLayer<SatNow>({
            id: 'traffic3d-sat-stalk', data: [picked], getSourcePosition: d => [d.lng, d.lat, 0], getTargetPosition: d => [d.lng, d.lat, d.km * 1000],
            getColor: [...hexRgb(SAT_GROUP_COLOR[picked.group]), 110] as [number, number, number, number], getWidth: 1,
          })]
        : []),
      // the constellations: thousands of small dots that together make a shell round the Earth
      ...(dense.length > 0
        ? [new ScatterplotLayer<SatNow>({
            id: 'traffic3d-sats-dense', data: dense, getPosition: d => [d.lng, d.lat, d.km * 1000],
            getRadius: d => (d.norad === data.satPicked ? 4 : 1.3), radiusUnits: 'pixels', billboard: true,
            getFillColor: d => [...satRgb(d), d.norad === data.satPicked ? 255 : 165] as [number, number, number, number],
            // not clickable: thousands of them cover the globe, and a click there is for the country under them
            parameters: GLOW,
            updateTriggers: { getRadius: [data.satPicked], getFillColor: [data.satPicked] },
          })]
        : []),
      // the rest: a soft glow under a bright dot, the stations bigger
      ...(main.length > 0
        ? [new ScatterplotLayer<SatNow>({
            id: 'traffic3d-sats-glow', data: main, getPosition: d => [d.lng, d.lat, d.km * 1000],
            getRadius: d => (STATIONS[d.norad] ? 12 : 6), radiusUnits: 'pixels', billboard: true,
            getFillColor: d => [...satRgb(d), STATIONS[d.norad] ? 70 : 38] as [number, number, number, number],
            parameters: GLOW,
          }),
          new ScatterplotLayer<SatNow>({
            id: 'traffic3d-sats', data: main, getPosition: d => [d.lng, d.lat, d.km * 1000],
            getRadius: d => (d.norad === data.satPicked ? 5.5 : STATIONS[d.norad] ? 4.5 : d.group === 'geo' ? 1.8 : 2.2), radiusUnits: 'pixels', billboard: true,
            getFillColor: d => [...satRgb(d), 245] as [number, number, number, number],
            pickable: true, onClick: pickSat,
            updateTriggers: { getRadius: [data.satPicked] },
          })]
        : []),
      ...(stations.length > 0
        ? [new TextLayer<SatNow>({
            id: 'traffic3d-sat-names', data: stations, getPosition: d => [d.lng, d.lat, d.km * 1000], getText: d => STATIONS[d.norad] ?? '',
            getSize: 12, sizeUnits: 'pixels', getColor: [241, 245, 249, 230], getPixelOffset: [0, -14], billboard: true,
            fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', fontWeight: 600,
            fontSettings: { sdf: true }, outlineWidth: 3, outlineColor: [2, 6, 23, 220],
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
      try { return !!overlay.pickObject({ x, y, radius: PICK_RADIUS, layerIds: PICKABLE }) } catch { return false }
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
