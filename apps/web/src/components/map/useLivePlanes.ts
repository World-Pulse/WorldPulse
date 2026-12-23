'use client'
/**
 * The map's Aircraft layer (Oct 19, 2026; all planes since Dec 1, 2026, lib/map-aircraft.ts): every plane in view
 * from GET /api/v1/aircraft/live?scope=world, asked for again as the map moves (lib/map-viewport.ts) and every
 * minute, each carried forward along its track from when it was read. Emergencies and military or government
 * planes are the ringed discs; the rest are quiet airliner shapes. A click opens its pop-up at once, then fills in
 * its description, operator and route (GET /api/v1/aircraft/plane/:hex) and draws its trail and route on the map:
 * since Dec 9, 2026 the route as two legs that meet at the plane (pickFeatures), moved with it as it flies, and kept
 * while the plane is followed after its pop-up closes.
 */

import { useEffect, useRef, type MutableRefObject } from 'react'
import { offLayer, onLayer, styleUsable, whenStyleUsable } from '@/lib/map-utils'
import { MAP_ICON, PLANE_TIER_COLOR, ensureMapIcon } from '@/lib/map-icons'
import {
  aircraftPopupHtml, greatCircle, placeNow, planeIcon, planeIconRotation, planesFromRows, routeLabel,
  type PlanePopup, type RouteAirport, type ViewPlane, type WorldPlanes,
} from '@/lib/map-aircraft'
import { areaFor, areaParam, boundsOf, covers, viewLimit, type Area } from '@/lib/map-viewport'
import { onTraffic, publishTraffic, traffic } from '@/lib/traffic-store'
import { followButtonHtml, routeNote } from '@/lib/map-follow'
import { FONT_BOLD } from '@/lib/map-style'
import type { NearbyTopic } from '@/lib/map-nearby'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMap = any

/**
 * The ids the page has used since Oct 19 (kept: the page's click handling knows them); since Dec 8, 2026 `dots`, the
 * planes zoomed out, and `sos`, the ring round a plane in an emergency
 */
export const PLANE_IDS = {
  src: 'adsb-aircraft', layer: 'adsb-aircraft-symbols', pick: 'adsb-selected', pickLine: 'adsb-selected-line', pickRoute: 'adsb-selected-route',
  dots: 'adsb-aircraft-dots', sos: 'adsb-aircraft-sos',
  // since Dec 9, 2026: the picked plane's airports, a ring and its code at each end of its route, and the leg of its
  // route already flown (pickRoute is the leg ahead)
  pickAirport: 'adsb-selected-airport', pickAirportLabel: 'adsb-selected-airport-label', pickFlown: 'adsb-selected-flown',
}

/**
 * The picked plane's route (Dec 9, 2026: the grey one was hard to see): the leg ahead a bright dashed line, the leg
 * flown a faint solid one
 */
export const ROUTE_COLOR = '#fbbf24'
/**
 * Zoomed out further than this, planes are small glowing dots (Dec 8, 2026): a plane shape a few pixels wide is a
 * speck that can't show its track, and the sky over Europe a carpet of them
 */
export const PLANE_DOTS_BELOW = 3.5
/** From this zoom planes glide along their tracks between reads (below it a plane moves less than a pixel) */
export const GLIDE_ZOOM = 7
/** Planes on the ground show from this zoom (airports) */
export const GROUND_ZOOM = 9
const GLIDE_MS = 4_000
const REFRESH_MS = 60_000
/** Asked again this soon while the server makes its first read */
const COLD_RETRY_MS = 15_000

interface Opts {
  mapRef:   MutableRefObject<AnyMap>
  mapReady: boolean
  on:       boolean
  popupRef: MutableRefObject<{ remove: () => void } | null>
  dotRef:   MutableRefObject<(html: string, at: unknown, skipId?: string, topic?: NearbyTopic) => string>
  /** How many planes the layer knows of worldwide */
  onCount:  (n: number) => void
}

interface PlaneDetails {
  at: string | null
  plane: PlanePopup & { lat: number; lng: number }
  trail: Array<[number, number, number | null, number]>
  route: { plausible: boolean; from: RouteAirport | null; to: RouteAirport | null } | null
}

type PickFeature =
  | { type: 'Feature'; properties: { kind: 'trail' | 'route'; leg?: 'flown' | 'ahead' }; geometry: { type: 'LineString'; coordinates: Array<[number, number]> } }
  | { type: 'Feature'; properties: { kind: 'airport'; label: string }; geometry: { type: 'Point'; coordinates: [number, number] } }

/**
 * The picked plane drawn on the map (Dec 9, 2026): its trail up to where it is now, and its route as two legs that meet
 * at the plane, the leg flown from the first airport and the leg ahead to the second, with each airport marked. A
 * long-haul plane is rarely on the great circle between its airports (ELY010 over Ireland, JFK to Tel Aviv, flew 300 km
 * north of it), so one line from airport to airport could miss the plane and, close in, the screen.
 */
export function pickFeatures(d: Pick<PlaneDetails, 'trail' | 'route'>, now: [number, number]): PickFeature[] {
  const features: PickFeature[] = []
  if (d.trail.length) {
    features.push({ type: 'Feature', properties: { kind: 'trail' }, geometry: { type: 'LineString', coordinates: [...d.trail.map(p => [p[0], p[1]] as [number, number]), now] } })
  }
  const r = d.route
  if (r?.plausible && r.from && r.to) {
    const here = { lng: now[0], lat: now[1] }
    features.push({ type: 'Feature', properties: { kind: 'route', leg: 'flown' }, geometry: { type: 'LineString', coordinates: greatCircle(r.from, here) } })
    features.push({ type: 'Feature', properties: { kind: 'route', leg: 'ahead' }, geometry: { type: 'LineString', coordinates: greatCircle(here, r.to) } })
    for (const a of [r.from, r.to]) {
      features.push({ type: 'Feature', properties: { kind: 'airport', label: a.iata || a.icao }, geometry: { type: 'Point', coordinates: [a.lng, a.lat] } })
    }
  }
  return features
}

/** The planes as map features: placed where they are now, the ones on the ground only close in */
export function planeFeatures(planes: readonly ViewPlane[], readAtMs: number, nowMs: number, zoom: number) {
  const features = []
  for (const p of planes) {
    if (p.alt === 'ground' && zoom < GROUND_ZOOM) continue
    const [lng, lat] = placeNow(p, readAtMs, nowMs)
    features.push({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [lng, lat] },
      properties: {
        hex: p.hex, tier: p.tier, icon: planeIcon(p.tier), rotate: planeIconRotation(p.tier, p.track),
        alt: p.alt == null ? '' : String(p.alt), callsign: p.callsign ?? '', type: p.type ?? '', why: p.why ?? '',
        speed: p.speed ?? -1, track: p.track ?? -1, vrate: p.vrate ?? 0,
      },
    })
  }
  return features
}

export function useLivePlanes({ mapRef, mapReady, on, popupRef, dotRef, onCount }: Opts) {
  const state = useRef<{
    area: Area | null; planes: ViewPlane[]; readAt: number; at: string | null; asking: AbortController | null
    /** The picked plane as drawn: its details, where it was last drawn, and its pop-up (while open) */
    pick: { hex: string; d: PlaneDetails; now: [number, number]; popup: unknown; open: boolean } | null
  }>({
    area: null, planes: [], readAt: 0, at: null, asking: null, pick: null,
  })

  useEffect(() => {
    const map: AnyMap = mapRef.current
    if (!map) return
    const s = state.current
    let disposed = false

    const removeAll = () => {
      try {
        for (const id of [PLANE_IDS.layer, PLANE_IDS.dots, PLANE_IDS.sos]) offLayer(map, id)
        for (const id of [PLANE_IDS.layer, PLANE_IDS.dots, PLANE_IDS.sos, PLANE_IDS.pickLine, PLANE_IDS.pickRoute, PLANE_IDS.pickFlown, PLANE_IDS.pickAirport, PLANE_IDS.pickAirportLabel]) if (map.getLayer(id)) map.removeLayer(id)
        for (const id of [PLANE_IDS.src, PLANE_IDS.pick]) if (map.getSource(id)) map.removeSource(id)
      } catch { /* ignore */ }
    }

    if (!on) {
      s.asking?.abort()
      removeAll()
      s.area = null
      s.planes = []
      s.pick = null
      onCount(0)
      publishTraffic({ planes: [], trailOf: null, trail: [], openPlane: null })
      return
    }

    const clearPick = () => {
      s.pick = null
      publishTraffic({ trailOf: null, trail: [] })
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ;(map.getSource(PLANE_IDS.pick) as any)?.setData({ type: 'FeatureCollection', features: [] })
      } catch { /* ignore */ }
    }

    /** Whether the map follows this plane (components/map/useFollow.ts) */
    const followed = (hex: string) => traffic.follow?.kind === 'plane' && traffic.follow.id === hex

    /** The trail behind the picked plane and the route it is flying, through where it is now */
    const drawPick = (d: PlaneDetails, now: [number, number]) => {
      if (!styleUsable(map)) return
      const data = { type: 'FeatureCollection', features: pickFeatures(d, now) }
      if (!map.getSource(PLANE_IDS.pick)) {
        map.addSource(PLANE_IDS.pick, { type: 'geojson', data })
        const before = map.getLayer(PLANE_IDS.layer) ? PLANE_IDS.layer : undefined
        map.addLayer({
          id: PLANE_IDS.pickFlown, type: 'line', source: PLANE_IDS.pick, filter: ['all', ['==', ['get', 'kind'], 'route'], ['==', ['get', 'leg'], 'flown']],
          layout: { 'line-cap': 'round' },
          paint: { 'line-color': ROUTE_COLOR, 'line-width': 1.4, 'line-opacity': 0.45 },
        }, before)
        map.addLayer({
          id: PLANE_IDS.pickRoute, type: 'line', source: PLANE_IDS.pick, filter: ['all', ['==', ['get', 'kind'], 'route'], ['==', ['get', 'leg'], 'ahead']],
          layout: { 'line-cap': 'round' },
          paint: { 'line-color': ROUTE_COLOR, 'line-width': 1.8, 'line-opacity': 0.95, 'line-dasharray': [2, 2] },
        }, before)
        map.addLayer({
          id: PLANE_IDS.pickAirport, type: 'circle', source: PLANE_IDS.pick, filter: ['==', ['get', 'kind'], 'airport'],
          paint: { 'circle-radius': 4.5, 'circle-color': '#0f172a', 'circle-stroke-color': ROUTE_COLOR, 'circle-stroke-width': 2 },
        })
        map.addLayer({
          id: PLANE_IDS.pickAirportLabel, type: 'symbol', source: PLANE_IDS.pick, filter: ['==', ['get', 'kind'], 'airport'],
          layout: {
            'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top',
            'text-allow-overlap': true, 'text-ignore-placement': true,
          },
          paint: { 'text-color': '#fde68a', 'text-halo-color': '#0f172a', 'text-halo-width': 1.4 },
        })
        map.addLayer({
          id: PLANE_IDS.pickLine, type: 'line', source: PLANE_IDS.pick, filter: ['==', ['get', 'kind'], 'trail'],
          paint: { 'line-color': '#22d3ee', 'line-width': 2, 'line-opacity': 0.85 },
        }, before)
      } else {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ;(map.getSource(PLANE_IDS.pick) as any).setData(data)
      }
    }

    /** The picked plane's drawing moved to where the plane is now (it glides on with the others) */
    const redrawPick = () => {
      const pk = s.pick
      if (!pk) return
      const p = s.planes.find(x => x.hex === pk.hex)
      if (p) pk.now = placeNow(p, s.readAt, Date.now())
      try { drawPick(pk.d, pk.now) } catch { /* drawn again next time */ }
    }

    const draw = async () => {
      if (disposed || !styleUsable(map)) return
      const data = { type: 'FeatureCollection' as const, features: planeFeatures(s.planes, s.readAt, Date.now(), map.getZoom()) }
      await Promise.all([MAP_ICON.airliner, MAP_ICON.planeMil, MAP_ICON.planeSos].map(icon => ensureMapIcon(map, icon)))
      if (disposed || !styleUsable(map)) return
      const src = map.getSource(PLANE_IDS.src)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (src) { (src as any).setData(data); redrawPick(); return }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      map.addSource(PLANE_IDS.src, { type: 'geojson', data: data as any })
      const tierColor = ['match', ['get', 'tier'], 3, PLANE_TIER_COLOR[3], 2, PLANE_TIER_COLOR[2], 1, PLANE_TIER_COLOR[1], '#7dd3fc']
      // zoomed out: small glowing dots, the lit-up ones bigger (Dec 8, 2026)
      map.addLayer({
        id: PLANE_IDS.dots, type: 'circle', source: PLANE_IDS.src, maxzoom: PLANE_DOTS_BELOW,
        paint: {
          'circle-color': tierColor,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['match', ['get', 'tier'], 3, 3, 2, 2.2, 1.1], 3.5, ['match', ['get', 'tier'], 3, 4, 2, 2.8, 1.7]],
          'circle-blur': 0.4,
          'circle-opacity': ['match', ['get', 'tier'], 3, 1, 2, 0.95, 0.75],
          'circle-pitch-alignment': 'map',
        },
      })
      // a plane in an emergency: a red ring round it at every zoom
      map.addLayer({
        id: PLANE_IDS.sos, type: 'circle', source: PLANE_IDS.src, filter: ['==', ['get', 'tier'], 3],
        paint: {
          'circle-color': 'rgba(0,0,0,0)', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 7, 8, 13],
          'circle-stroke-color': PLANE_TIER_COLOR[3], 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.8,
          'circle-pitch-alignment': 'map',
        },
      })
      map.addLayer({
        id: PLANE_IDS.layer,
        type: 'symbol',
        source: PLANE_IDS.src,
        minzoom: PLANE_DOTS_BELOW,
        layout: {
          'icon-image':              ['get', 'icon'],
          'icon-rotate':             ['get', 'rotate'],
          'icon-rotation-alignment': 'map',
          // the airliner shape for every plane: wide-bodies a little bigger, the lit-up ones bigger still
          'icon-size': ['interpolate', ['linear'], ['zoom'],
            3.5, ['match', ['get', 'tier'], 3, 0.72, 2, 0.62, 1, 0.56, 0.5],
            7, ['match', ['get', 'tier'], 3, 0.9, 2, 0.8, 1, 0.74, 0.66],
            10, ['match', ['get', 'tier'], 3, 1.1, 2, 1, 1, 0.95, 0.85]],
          'icon-allow-overlap':      true,
          'icon-ignore-placement':   true,
          // lit-up planes drawn on top
          'symbol-sort-key':         ['get', 'tier'],
        },
        paint: {
          'icon-opacity': ['match', ['get', 'tier'], 3, 1, 2, 1, 1, 0.95, 0.88],
        },
      })
      // after the basemap changes the layers are added again; their old handlers are still on the map
      for (const id of [PLANE_IDS.layer, PLANE_IDS.dots, PLANE_IDS.sos]) {
        offLayer(map, id)
        onLayer(map, 'mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer' })
        onLayer(map, 'mouseleave', id, () => { map.getCanvas().style.cursor = '' })
        onLayer(map, 'click', id, (e: AnyMap) => {
          const f = e.features?.[0]
          if (f) void openPlane(String(f.properties?.hex ?? ''), f.geometry.coordinates as [number, number])
        })
      }
      // (after the basemap changes: the picked plane's drawing comes back with the planes)
      redrawPick()
    }

    /** Each pop-up opened; a plane's details that come back after a newer one was opened are dropped */
    let opened = 0

    /** The pop-up of a plane, at a place (the flat icon's, or where a 3D plane was clicked) */
    const openPlane = async (hex: string, coords: [number, number]) => {
      // (a plane the layer hasn't listed, found with the search box, opens too: its details fill the pop-up in)
      const p = s.planes.find(x => x.hex === hex)
      const basic: PlanePopup = {
        hex, callsign: p?.callsign ?? null, reg: null, type: p?.type ?? null, desc: null, operator: null, alt: p?.alt ?? null,
        speed: p?.speed ?? null, track: p?.track ?? null,
        squawk: p?.why?.match(/squawk (\d{4})/)?.[1] ?? null,
        emergency: p?.tier === 3 ? (p.why?.replace(/ \(squawk.*$/, '') ?? 'Emergency') : null, military: p?.tier === 2,
        why: p?.why ?? null, tier: p?.tier ?? 0, vrate: p?.vrate ?? null,
      }
      // its Follow button keeps it in the middle of the map (components/map/useFollow.ts)
      const follow = followButtonHtml('plane', hex, p?.callsign || hex.toUpperCase())
      const mine = ++opened
      const { default: ml } = await import('maplibre-gl')
      if (mine !== opened) return
      if (popupRef.current) { popupRef.current.remove(); popupRef.current = null }
      clearPick()
      const popup = new ml.Popup({ closeButton: true, closeOnClick: false, offset: 14, className: 'wp-map-popup' })
        .setLngLat(coords)
        .setHTML(dotRef.current(aircraftPopupHtml(basic, s.at) + follow, coords, undefined, 'air'))
        .addTo(map)
      let closed = false
      popup.on('close', () => {
        closed = true
        const pk = s.pick
        if (!pk || pk.popup !== popup) return
        pk.open = false
        // its trail and route stay while the plane is followed: decided once the click that closed it is done (tilted,
        // the Follow button closes the pop-up as it starts following)
        setTimeout(() => { if (s.pick === pk && !pk.open && !followed(pk.hex)) clearPick() }, 0)
      })
      popupRef.current = popup
      try {
        const res = await fetch(`${API_URL}/api/v1/aircraft/plane/${encodeURIComponent(hex)}`)
        if (!res.ok || mine !== opened) return
        const d = await res.json() as PlaneDetails
        if (mine !== opened || !d?.plane) return
        // its details fill the pop-up in while it is open; drawn on the map too while it is open or followed
        const shown = !closed && popupRef.current === popup
        if (!shown && !followed(hex)) return
        if (shown) {
          const full: PlanePopup = {
            ...basic, ...d.plane, tier: basic.tier, vrate: d.plane.vrate ?? basic.vrate,
            route: d.route?.plausible ? routeLabel(d.route.from, d.route.to) : undefined,
          }
          popup.setHTML(dotRef.current(aircraftPopupHtml(full, d.at ?? s.at) + follow, coords, undefined, 'air'))
        }
        s.pick = { hex, d, now: coords, popup, open: shown }
        redrawPick()
        // the route for the follow pill (lib/map-follow.ts), kept while this plane is followed after its pop-up closes
        publishTraffic({ trailOf: hex, trail: d.trail ?? [], noteOf: hex, note: d.route?.plausible ? routeNote(d.route.from, d.route.to) : null })
      } catch { /* the pop-up keeps what it has */ }
    }

    // following ends (Stop, a drag, the plane lost): its trail and route go too, unless its pop-up is still open
    const offTraffic = onTraffic(() => {
      const pk = s.pick
      if (pk && !pk.open && !followed(pk.hex)) clearPick()
    })

    const ask = async (force: boolean) => {
      if (disposed) return
      const b = boundsOf(map)
      const zoom = map.getZoom()
      if (!b) return
      if (!force && covers(s.area, b, zoom)) return
      const area = areaFor(b, zoom)
      s.asking?.abort()
      const asking = new AbortController()
      s.asking = asking
      const bbox = areaParam(area)
      try {
        const res = await fetch(`${API_URL}/api/v1/aircraft/live?scope=world&limit=${viewLimit(window.innerWidth)}${bbox ? `&bbox=${bbox}` : ''}`, { signal: asking.signal })
        if (!res.ok) { console.warn(`[map][aircraft] HTTP ${res.status}`); return }
        const json = await res.json() as WorldPlanes
        if (disposed || asking.signal.aborted) return
        // the server's first read of the day is still running: ask again soon
        if (!json.at) { if (!retry) retry = setTimeout(() => { retry = null; void ask(true) }, COLD_RETRY_MS); return }
        s.area = area
        s.planes = planesFromRows(json.fields ?? [], json.planes ?? [])
        s.at = json.at
        s.readAt = json.at ? Date.parse(json.at) : Date.now()
        onCount(json.total ?? s.planes.length)
        publishTraffic({ planes: s.planes, readAt: s.readAt, openPlane: (hex, at) => { void openPlane(hex, at) } })
        await draw()
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') console.warn('[map] Aircraft layer error:', err)
      }
    }

    let moveTimer: ReturnType<typeof setTimeout> | null = null
    let retry: ReturnType<typeof setTimeout> | null = null
    const onMove = () => {
      if (moveTimer) clearTimeout(moveTimer)
      moveTimer = setTimeout(() => { void ask(false) }, 400)
    }
    // zooming across the ground or glide zooms changes what is drawn, not what is asked for
    const onZoomEnd = () => { void draw() }

    whenStyleUsable(map, () => { void ask(true) })
    map.on('moveend', onMove)
    map.on('zoomend', onZoomEnd)
    const refresh = setInterval(() => { if (document.visibilityState === 'visible') void ask(true) }, REFRESH_MS)
    const glide = setInterval(() => {
      if (document.visibilityState !== 'visible' || !s.planes.length || map.getZoom() < GLIDE_ZOOM) return
      // hidden while the map shows planes in 3D (useTraffic3D), which glide on their own
      try { if (map.getLayoutProperty(PLANE_IDS.layer, 'visibility') === 'none') return } catch { /* not added yet */ }
      void draw()
    }, GLIDE_MS)

    return () => {
      disposed = true
      offTraffic()
      s.asking?.abort()
      if (moveTimer) clearTimeout(moveTimer)
      if (retry) clearTimeout(retry)
      clearInterval(refresh)
      clearInterval(glide)
      map.off('moveend', onMove)
      map.off('zoomend', onZoomEnd)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, mapReady])
}
