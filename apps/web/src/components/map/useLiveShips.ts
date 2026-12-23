'use client'
/**
 * The live ships of the map's Ships layer (Oct 19, 2026; every ship near every coast since Dec 1, 2026,
 * lib/map-ships-live.ts): the ships in view from GET /api/v1/maritime/live?scope=world, asked for again as the map
 * moves (lib/map-viewport.ts) and every minute, each an arrow turned to its heading, coloured by what it is and
 * sized by its length. A click opens its pop-up at once, then fills in its size, destination and ETA
 * (GET /api/v1/maritime/ship/:mmsi). Since Dec 9, 2026 (Devon, Dec 8: "POL to POD line showing a rough routing
 * line") it also draws a rough line by sea to the port the destination names (the API's `route`), the port marked
 * with its name, kept while the ship is followed after its pop-up closes. AIS says nothing of the port a ship left,
 * so the line starts at the ship.
 */

import { useEffect, useRef, type MutableRefObject } from 'react'
import { offLayer, onLayer, styleUsable, whenStyleUsable } from '@/lib/map-utils'
import { MAP_ICON, SHIP_KIND_COLOR, ensureMapIcon } from '@/lib/map-icons'
import { liveShipIconId, liveShipPopupHtml, shipResting, shipRotation, shipScale, shipsFromRows, type LiveShipProps, type ViewShip } from '@/lib/map-ships-live'
import { areaFor, areaParam, boundsOf, covers, viewLimit, type Area } from '@/lib/map-viewport'
import { onTraffic, publishTraffic, traffic } from '@/lib/traffic-store'
import { followButtonHtml } from '@/lib/map-follow'
import { FONT_BOLD } from '@/lib/map-style'
import { ROUTE_COLOR } from './useLivePlanes'
import type { NearbyTopic } from '@/lib/map-nearby'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMap = any

/**
 * The ids the page has used since Oct 19; `dots`: the ships zoomed out (Dec 8, 2026); `pick`: the picked ship's line by
 * sea to its port, and the port (Dec 9, 2026)
 */
export const SHIP_IDS = {
  src: 'ais-live', layer: 'ais-live-ships', dots: 'ais-live-dots',
  pick: 'ais-selected', pickRoute: 'ais-selected-route', pickPort: 'ais-selected-port', pickPortLabel: 'ais-selected-port-label',
}

/** The API's rough line by sea to the port a ship is bound for (apps/api/src/lib/sea-route.ts) */
export interface ShipRoute {
  to: { code: string; name: string | null; lat: number; lng: number }
  /** [lng, lat], from the ship */
  line: Array<[number, number]>
  km: number
}

/**
 * The picked ship's line drawn on the map: from where the ship is now along the rough way by sea, and its port marked
 * with its name (or code). The line's first point is the ship as it was when the line was asked for; it is moved to
 * where the ship is now (a ship moves a few hundred metres a minute)
 */
export function shipPickFeatures(route: ShipRoute, now: [number, number]) {
  const rest = route.line.slice(1)
  // (keep the line one piece across the date line, from where the ship is now)
  let lng = now[0]
  while (rest.length && rest[0]![0] - lng > 180) lng += 360
  while (rest.length && rest[0]![0] - lng < -180) lng -= 360
  return [
    { type: 'Feature' as const, properties: { kind: 'route' }, geometry: { type: 'LineString' as const, coordinates: [[lng, now[1]] as [number, number], ...rest] } },
    {
      type: 'Feature' as const, properties: { kind: 'port', label: route.to.name || route.to.code },
      geometry: { type: 'Point' as const, coordinates: [route.to.lng, route.to.lat] as [number, number] },
    },
  ]
}
const REFRESH_MS = 60_000
/**
 * Zoomed out further than this, ships are small glowing dots in their kind's colour (Dec 8, 2026): a hull a few pixels
 * long can't show its heading, and thousands of them along a coast read as a smudge
 */
export const SHIP_DOTS_BELOW = 4.5
/** Every hull and rest-dot icon (made once per map) */
const SHIP_ICONS = [
  MAP_ICON.shipTanker, MAP_ICON.shipCargo, MAP_ICON.shipPassenger, MAP_ICON.shipFishing, MAP_ICON.shipMilitary, MAP_ICON.shipOther,
  MAP_ICON.restTanker, MAP_ICON.restCargo, MAP_ICON.restPassenger, MAP_ICON.restFishing, MAP_ICON.restMilitary, MAP_ICON.restOther,
]
/** A kind's colour, as the map's style reads it */
const KIND_COLOR = ['match', ['get', 'kind'], 'tanker', SHIP_KIND_COLOR.tanker, 'cargo', SHIP_KIND_COLOR.cargo,
  'passenger', SHIP_KIND_COLOR.passenger, 'fishing', SHIP_KIND_COLOR.fishing, 'military', SHIP_KIND_COLOR.military, SHIP_KIND_COLOR.other]

interface Opts {
  mapRef:   MutableRefObject<AnyMap>
  mapReady: boolean
  on:       boolean
  popupRef: MutableRefObject<{ remove: () => void } | null>
  dotRef:   MutableRefObject<(html: string, at: unknown, skipId?: string, topic?: NearbyTopic) => string>
  /** How many ships the layer knows of worldwide */
  onCount:  (n: number) => void
  /** The feed resting on the straits to keep the server fast (its reason), or null */
  onResting?: (note: string | null) => void
}

export function shipFeatures(ships: readonly ViewShip[]) {
  return ships.map(s => {
    const resting = shipResting(s.sog, s.nav)
    return {
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] },
      properties: {
        mmsi: s.mmsi, kind: s.kind, name: s.name ?? '', icon: liveShipIconId(s.kind, resting), rotate: resting ? 0 : shipRotation(s.heading, s.cog),
        scale: shipScale(s.len), sog: s.sog ?? -1, nav: s.nav ?? -1, resting: resting ? 1 : 0,
      },
    }
  })
}

export function useLiveShips({ mapRef, mapReady, on, popupRef, dotRef, onCount, onResting }: Opts) {
  const state = useRef<{
    area: Area | null; ships: ViewShip[]; at: string | null; asking: AbortController | null
    /** The picked ship's line as drawn: where it was last drawn from, and its pop-up (while open) */
    pick: { mmsi: string; route: ShipRoute; now: [number, number]; popup: unknown; open: boolean } | null
  }>({
    area: null, ships: [], at: null, asking: null, pick: null,
  })

  useEffect(() => {
    const map: AnyMap = mapRef.current
    if (!map) return
    const s = state.current
    let disposed = false

    if (!on) {
      s.asking?.abort()
      try {
        offLayer(map, SHIP_IDS.layer)
        offLayer(map, SHIP_IDS.dots)
        for (const id of [SHIP_IDS.layer, SHIP_IDS.dots, SHIP_IDS.pickRoute, SHIP_IDS.pickPort, SHIP_IDS.pickPortLabel]) if (map.getLayer(id)) map.removeLayer(id)
        for (const id of [SHIP_IDS.src, SHIP_IDS.pick]) if (map.getSource(id)) map.removeSource(id)
      } catch { /* ignore */ }
      s.area = null
      s.ships = []
      s.pick = null
      onCount(0)
      onResting?.(null)
      publishTraffic({ ships: [], openShip: null })
      return
    }

    const clearPick = () => {
      s.pick = null
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ;(map.getSource(SHIP_IDS.pick) as any)?.setData({ type: 'FeatureCollection', features: [] })
      } catch { /* ignore */ }
    }

    /** Whether the map follows this ship (components/map/useFollow.ts) */
    const followed = (mmsi: string) => traffic.follow?.kind === 'ship' && traffic.follow.id === mmsi

    /** The picked ship's line by sea to its port, from where it is now, and the port */
    const drawPick = () => {
      const pk = s.pick
      if (!pk || !styleUsable(map)) return
      const v = s.ships.find(x => x.mmsi === pk.mmsi)
      if (v) pk.now = [v.lng, v.lat]
      const data = { type: 'FeatureCollection', features: shipPickFeatures(pk.route, pk.now) }
      try {
        if (map.getSource(SHIP_IDS.pick)) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ;(map.getSource(SHIP_IDS.pick) as any).setData(data)
          return
        }
        map.addSource(SHIP_IDS.pick, { type: 'geojson', data })
        const before = map.getLayer(SHIP_IDS.dots) ? SHIP_IDS.dots : undefined
        map.addLayer({
          id: SHIP_IDS.pickRoute, type: 'line', source: SHIP_IDS.pick, filter: ['==', ['get', 'kind'], 'route'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': ROUTE_COLOR, 'line-width': 1.8, 'line-opacity': 0.9, 'line-dasharray': [2, 2] },
        }, before)
        map.addLayer({
          id: SHIP_IDS.pickPort, type: 'circle', source: SHIP_IDS.pick, filter: ['==', ['get', 'kind'], 'port'],
          paint: { 'circle-radius': 4.5, 'circle-color': '#0f172a', 'circle-stroke-color': ROUTE_COLOR, 'circle-stroke-width': 2 },
        })
        map.addLayer({
          id: SHIP_IDS.pickPortLabel, type: 'symbol', source: SHIP_IDS.pick, filter: ['==', ['get', 'kind'], 'port'],
          layout: {
            'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top',
            'text-allow-overlap': true, 'text-ignore-placement': true,
          },
          paint: { 'text-color': '#fde68a', 'text-halo-color': '#0f172a', 'text-halo-width': 1.4 },
        })
      } catch { /* drawn again next time */ }
    }

    /** Each pop-up opened; a ship's details that come back after a newer one was opened are dropped */
    let opened = 0

    /** The pop-up of a ship, at a place (the flat icon's, or where a 3D ship was clicked) */
    const openShip = async (mmsi: string, coords: [number, number]) => {
      // (a ship the layer hasn't listed, found with the search box, opens too: its details fill the pop-up in)
      const v = s.ships.find(x => x.mmsi === mmsi)
      const basic: LiveShipProps = {
        mmsi, name: v?.name ?? null, kind: v?.kind ?? 'other', sog: v?.sog ?? null, cog: v?.cog ?? null, heading: v?.heading ?? null,
        nav: v?.nav ?? null, dest: null, area: null, seen: null, len: v?.len ?? null,
      }
      // its Follow button keeps it in the middle of the map (components/map/useFollow.ts)
      const follow = followButtonHtml('ship', mmsi, v?.name || `MMSI ${mmsi}`)
      const mine = ++opened
      const { default: ml } = await import('maplibre-gl')
      if (mine !== opened) return
      if (popupRef.current) { popupRef.current.remove(); popupRef.current = null }
      clearPick()
      // closed by the map's own click handler (page.tsx), as the planes' are: with closeOnClick, the click on a 3D ship
      // that opened it reached the map just after and closed it at once
      const popup = new ml.Popup({ closeButton: true, closeOnClick: false, offset: 12, className: 'wp-map-popup' })
        .setLngLat(coords)
        .setHTML(dotRef.current(liveShipPopupHtml(basic) + follow, coords, undefined, 'sea'))
        .addTo(map)
      let closed = false
      popup.on('close', () => {
        closed = true
        const pk = s.pick
        if (!pk || pk.popup !== popup) return
        pk.open = false
        // its line stays while the ship is followed (decided once the click that closed the pop-up is done)
        setTimeout(() => { if (s.pick === pk && !pk.open && !followed(pk.mmsi)) clearPick() }, 0)
      })
      popupRef.current = popup
      try {
        const res = await fetch(`${API_URL}/api/v1/maritime/ship/${mmsi}`)
        if (!res.ok || mine !== opened) return
        const d = await res.json() as { ship?: LiveShipProps; route?: ShipRoute | null }
        if (mine !== opened || !d.ship) return
        const shown = !closed && popupRef.current === popup
        const to = d.route ? { code: d.route.to.code, name: d.route.to.name, km: d.route.km } : null
        if (shown) popup.setHTML(dotRef.current(liveShipPopupHtml({ ...basic, ...d.ship, to }) + follow, coords, undefined, 'sea'))
        if (d.route?.line?.length && (shown || followed(mmsi))) {
          s.pick = { mmsi, route: d.route, now: coords, popup, open: shown }
          drawPick()
        }
        // where it is bound, for the follow pill (lib/map-follow.ts)
        const port = d.route ? (d.route.to.name ? `${d.route.to.name} (${d.route.to.code})` : d.route.to.code) : d.ship.dest
        publishTraffic({ noteOf: mmsi, note: port ? `bound for ${port}` : null })
      } catch { /* the pop-up keeps what it has */ }
    }

    // following ends (Stop, a drag, the ship lost): its line goes too, unless its pop-up is still open
    const offTraffic = onTraffic(() => {
      const pk = s.pick
      if (pk && !pk.open && !followed(pk.mmsi)) clearPick()
    })

    const draw = async () => {
      if (disposed || !styleUsable(map)) return
      await Promise.all(SHIP_ICONS.map(icon => ensureMapIcon(map, icon)))
      if (disposed || !styleUsable(map)) return
      const data = { type: 'FeatureCollection' as const, features: shipFeatures(s.ships) }
      const src = map.getSource(SHIP_IDS.src)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (src) { (src as any).setData(data); drawPick(); return }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      map.addSource(SHIP_IDS.src, { type: 'geojson', data: data as any })
      // zoomed out: a small glowing dot in the kind's colour (Dec 8, 2026)
      map.addLayer({
        id: SHIP_IDS.dots, type: 'circle', source: SHIP_IDS.src, maxzoom: SHIP_DOTS_BELOW,
        paint: {
          'circle-color': KIND_COLOR,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.1, 4.5, 2],
          'circle-blur': 0.35,
          'circle-opacity': ['match', ['get', 'kind'], 'other', 0.55, 0.85],
          'circle-pitch-alignment': 'map',
        },
      })
      // closer in: a slim hull turned to its heading, or a dot when it rests; bigger ships a little bigger
      map.addLayer({
        id:     SHIP_IDS.layer,
        type:   'symbol',
        source: SHIP_IDS.src,
        minzoom: SHIP_DOTS_BELOW,
        layout: {
          'icon-image':              ['get', 'icon'],
          'icon-rotate':             ['get', 'rotate'],
          'icon-rotation-alignment': 'map',
          'icon-size': ['interpolate', ['linear'], ['zoom'],
            4.5, ['*', 0.5, ['get', 'scale']], 7, ['*', 0.72, ['get', 'scale']], 10, ['*', 0.95, ['get', 'scale']], 13, ['*', 1.25, ['get', 'scale']]],
          'icon-allow-overlap':      true,
          'icon-ignore-placement':   true,
          // moving ships over resting ones, the grey "other" ones under the rest
          'symbol-sort-key': ['+', ['case', ['==', ['get', 'resting'], 1], 0, 2], ['case', ['==', ['get', 'kind'], 'other'], 0, 1]],
        },
        paint: {
          'icon-opacity': ['case', ['==', ['get', 'resting'], 1], 0.7, ['==', ['get', 'kind'], 'other'], 0.8, 1],
        },
      })
      // after the basemap changes the layers are added again; their old handlers are still on the map
      for (const id of [SHIP_IDS.layer, SHIP_IDS.dots]) {
        offLayer(map, id)
        onLayer(map, 'mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer' })
        onLayer(map, 'mouseleave', id, () => { map.getCanvas().style.cursor = '' })
        onLayer(map, 'click', id, (e: AnyMap) => {
          const f = e.features?.[0]
          if (f) void openShip(String(f.properties?.mmsi ?? ''), f.geometry.coordinates as [number, number])
        })
      }
      // (after the basemap changes: the picked ship's line comes back with the ships)
      drawPick()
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
        const res = await fetch(`${API_URL}/api/v1/maritime/live?scope=world&limit=${viewLimit(window.innerWidth)}${bbox ? `&bbox=${bbox}` : ''}`, { signal: asking.signal })
        if (!res.ok) return
        const json = await res.json() as { fields?: string[]; ships?: unknown[][]; total?: number; at?: string | null; mode?: string | null; note?: string | null }
        if (disposed || asking.signal.aborted) return
        s.area = area
        s.ships = shipsFromRows(json.fields ?? [], json.ships ?? [])
        s.at = json.at ?? null
        onCount(json.total ?? s.ships.length)
        onResting?.(json.mode === 'straits' ? (json.note ?? 'resting') : null)
        publishTraffic({ ships: s.ships, openShip: (mmsi, at) => { void openShip(mmsi, at) } })
        await draw()
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') console.warn('[map] Live ships error:', err)
      }
    }

    let moveTimer: ReturnType<typeof setTimeout> | null = null
    const onMove = () => {
      if (moveTimer) clearTimeout(moveTimer)
      moveTimer = setTimeout(() => { void ask(false) }, 400)
    }

    whenStyleUsable(map, () => { void ask(true) })
    map.on('moveend', onMove)
    const refresh = setInterval(() => { if (document.visibilityState === 'visible') void ask(true) }, REFRESH_MS)

    return () => {
      disposed = true
      offTraffic()
      s.asking?.abort()
      if (moveTimer) clearTimeout(moveTimer)
      clearInterval(refresh)
      map.off('moveend', onMove)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, mapReady])
}
