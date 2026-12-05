'use client'
/**
 * The map's Aircraft layer (Oct 19, 2026; all planes since Dec 1, 2026, lib/map-aircraft.ts): every plane in view
 * from GET /api/v1/aircraft/live?scope=world, asked for again as the map moves (lib/map-viewport.ts) and every
 * minute, each carried forward along its track from when it was read. Emergencies and military or government
 * planes are the ringed discs; the rest are quiet airliner shapes. A click opens its pop-up at once, then fills in
 * its description, operator and route (GET /api/v1/aircraft/plane/:hex) and draws its trail and route on the map.
 */

import { useEffect, useRef, type MutableRefObject } from 'react'
import { offLayer, onLayer, styleUsable, whenStyleUsable } from '@/lib/map-utils'
import { MAP_ICON, ensureMapIcon } from '@/lib/map-icons'
import {
  aircraftPopupHtml, greatCircle, placeNow, planeIcon, planeIconRotation, planesFromRows, routeLabel,
  type PlanePopup, type RouteAirport, type ViewPlane, type WorldPlanes,
} from '@/lib/map-aircraft'
import { areaFor, areaParam, boundsOf, covers, viewLimit, type Area } from '@/lib/map-viewport'
import { publishTraffic } from '@/lib/traffic-store'
import { followButtonHtml } from '@/lib/map-follow'
import type { NearbyTopic } from '@/lib/map-nearby'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMap = any

/** The ids the page has used since Oct 19 (kept: the page's click handling knows them) */
export const PLANE_IDS = { src: 'adsb-aircraft', layer: 'adsb-aircraft-symbols', pick: 'adsb-selected', pickLine: 'adsb-selected-line', pickRoute: 'adsb-selected-route' }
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
  const state = useRef<{ area: Area | null; planes: ViewPlane[]; readAt: number; at: string | null; asking: AbortController | null }>({
    area: null, planes: [], readAt: 0, at: null, asking: null,
  })

  useEffect(() => {
    const map: AnyMap = mapRef.current
    if (!map) return
    const s = state.current
    let disposed = false

    const removeAll = () => {
      try {
        offLayer(map, PLANE_IDS.layer)
        for (const id of [PLANE_IDS.layer, PLANE_IDS.pickLine, PLANE_IDS.pickRoute]) if (map.getLayer(id)) map.removeLayer(id)
        for (const id of [PLANE_IDS.src, PLANE_IDS.pick]) if (map.getSource(id)) map.removeSource(id)
      } catch { /* ignore */ }
    }

    if (!on) {
      s.asking?.abort()
      removeAll()
      s.area = null
      s.planes = []
      onCount(0)
      publishTraffic({ planes: [], trailOf: null, trail: [], openPlane: null })
      return
    }

    const clearPick = () => {
      publishTraffic({ trailOf: null, trail: [] })
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ;(map.getSource(PLANE_IDS.pick) as any)?.setData({ type: 'FeatureCollection', features: [] })
      } catch { /* ignore */ }
    }

    /** The trail behind the picked plane and the route it is flying */
    const drawPick = (d: PlaneDetails, now: [number, number]) => {
      if (!styleUsable(map)) return
      const features: unknown[] = []
      if (d.trail.length) {
        features.push({ type: 'Feature', properties: { kind: 'trail' }, geometry: { type: 'LineString', coordinates: [...d.trail.map(p => [p[0], p[1]]), now] } })
      }
      if (d.route?.plausible && d.route.from && d.route.to) {
        features.push({ type: 'Feature', properties: { kind: 'route' }, geometry: { type: 'LineString', coordinates: greatCircle(d.route.from, d.route.to) } })
      }
      const data = { type: 'FeatureCollection', features }
      if (!map.getSource(PLANE_IDS.pick)) {
        map.addSource(PLANE_IDS.pick, { type: 'geojson', data })
        map.addLayer({
          id: PLANE_IDS.pickRoute, type: 'line', source: PLANE_IDS.pick, filter: ['==', ['get', 'kind'], 'route'],
          paint: { 'line-color': '#94a3b8', 'line-width': 1.2, 'line-opacity': 0.7, 'line-dasharray': [2, 3] },
        }, map.getLayer(PLANE_IDS.layer) ? PLANE_IDS.layer : undefined)
        map.addLayer({
          id: PLANE_IDS.pickLine, type: 'line', source: PLANE_IDS.pick, filter: ['==', ['get', 'kind'], 'trail'],
          paint: { 'line-color': '#22d3ee', 'line-width': 2, 'line-opacity': 0.85 },
        }, map.getLayer(PLANE_IDS.layer) ? PLANE_IDS.layer : undefined)
      } else {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ;(map.getSource(PLANE_IDS.pick) as any).setData(data)
      }
    }

    const draw = async () => {
      if (disposed || !styleUsable(map)) return
      const data = { type: 'FeatureCollection' as const, features: planeFeatures(s.planes, s.readAt, Date.now(), map.getZoom()) }
      await Promise.all([MAP_ICON.airliner, MAP_ICON.planeMil, MAP_ICON.planeSos].map(icon => ensureMapIcon(map, icon)))
      if (disposed || !styleUsable(map)) return
      const src = map.getSource(PLANE_IDS.src)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (src) { (src as any).setData(data); return }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      map.addSource(PLANE_IDS.src, { type: 'geojson', data: data as any })
      map.addLayer({
        id: PLANE_IDS.layer,
        type: 'symbol',
        source: PLANE_IDS.src,
        layout: {
          'icon-image':              ['get', 'icon'],
          'icon-rotate':             ['get', 'rotate'],
          'icon-rotation-alignment': 'map',
          // the lit-up ones are ringed discs at full size; the rest small airliner shapes, wide-bodies a little bigger
          'icon-size': ['interpolate', ['linear'], ['zoom'],
            1, ['match', ['get', 'tier'], 3, 0.55, 2, 0.32, 1, 0.34, 0.28],
            5, ['match', ['get', 'tier'], 3, 0.75, 2, 0.55, 1, 0.48, 0.4],
            9, ['match', ['get', 'tier'], 3, 1, 2, 0.9, 1, 0.75, 0.62]],
          'icon-allow-overlap':      true,
          'icon-ignore-placement':   true,
          // lit-up planes drawn on top
          'symbol-sort-key':         ['get', 'tier'],
        },
        paint: {
          'icon-opacity': ['match', ['get', 'tier'], 3, 1, 2, 1, 1, 0.9, 0.72],
        },
      })
      // after the basemap changes the layer is added again; its old handlers are still on the map
      offLayer(map, PLANE_IDS.layer)
      onLayer(map, 'mouseenter', PLANE_IDS.layer, () => { map.getCanvas().style.cursor = 'pointer' })
      onLayer(map, 'mouseleave', PLANE_IDS.layer, () => { map.getCanvas().style.cursor = '' })
      onLayer(map, 'click', PLANE_IDS.layer, (e: AnyMap) => {
        const f = e.features?.[0]
        if (f) void openPlane(String(f.properties?.hex ?? ''), f.geometry.coordinates as [number, number])
      })
    }

    /** The pop-up of a plane, at a place (the flat icon's, or where a 3D plane was clicked) */
    const openPlane = async (hex: string, coords: [number, number]) => {
      const p = s.planes.find(x => x.hex === hex)
      if (!p) return
      const basic: PlanePopup = {
        hex, callsign: p.callsign, reg: null, type: p.type, desc: null, operator: null, alt: p.alt, speed: p.speed, track: p.track,
        squawk: p.why?.match(/squawk (\d{4})/)?.[1] ?? null,
        emergency: p.tier === 3 ? (p.why?.replace(/ \(squawk.*$/, '') ?? 'Emergency') : null, military: p.tier === 2,
        why: p.why, tier: p.tier, vrate: p.vrate,
      }
      // its Follow button keeps it in the middle of the map (components/map/useFollow.ts)
      const follow = followButtonHtml('plane', hex, p.callsign || hex.toUpperCase())
      const { default: ml } = await import('maplibre-gl')
      if (popupRef.current) { popupRef.current.remove(); popupRef.current = null }
      clearPick()
      const popup = new ml.Popup({ closeButton: true, closeOnClick: false, offset: 14, className: 'wp-map-popup' })
        .setLngLat(coords)
        .setHTML(dotRef.current(aircraftPopupHtml(basic, s.at) + follow, coords, undefined, 'air'))
        .addTo(map)
      popup.on('close', () => { if (popupRef.current === popup || !popupRef.current) clearPick() })
      popupRef.current = popup
      try {
        const res = await fetch(`${API_URL}/api/v1/aircraft/plane/${encodeURIComponent(hex)}`)
        if (!res.ok || popupRef.current !== popup) return
        const d = await res.json() as PlaneDetails
        if (popupRef.current !== popup || !d?.plane) return
        const full: PlanePopup = {
          ...basic, ...d.plane, tier: basic.tier, vrate: d.plane.vrate ?? basic.vrate,
          route: d.route?.plausible ? routeLabel(d.route.from, d.route.to) : undefined,
        }
        popup.setHTML(dotRef.current(aircraftPopupHtml(full, d.at ?? s.at) + follow, coords, undefined, 'air'))
        drawPick(d, coords)
        publishTraffic({ trailOf: hex, trail: d.trail ?? [] })
      } catch { /* the pop-up keeps what it has */ }
    }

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
