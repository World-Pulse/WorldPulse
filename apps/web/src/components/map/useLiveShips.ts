'use client'
/**
 * The live ships of the map's Ships layer (Oct 19, 2026; every ship near every coast since Dec 1, 2026,
 * lib/map-ships-live.ts): the ships in view from GET /api/v1/maritime/live?scope=world, asked for again as the map
 * moves (lib/map-viewport.ts) and every minute, each an arrow turned to its heading, coloured by what it is and
 * sized by its length. A click opens its pop-up at once, then fills in its size, destination and ETA
 * (GET /api/v1/maritime/ship/:mmsi).
 */

import { useEffect, useRef, type MutableRefObject } from 'react'
import { offLayer, onLayer, styleUsable, whenStyleUsable } from '@/lib/map-utils'
import { MAP_ICON, ensureMapIcon } from '@/lib/map-icons'
import { liveShipIconId, liveShipPopupHtml, shipRotation, shipScale, shipsFromRows, type LiveShipProps, type ViewShip } from '@/lib/map-ships-live'
import { areaFor, areaParam, boundsOf, covers, viewLimit, type Area } from '@/lib/map-viewport'
import { publishTraffic } from '@/lib/traffic-store'
import { followButtonHtml } from '@/lib/map-follow'
import type { NearbyTopic } from '@/lib/map-nearby'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMap = any

/** The ids the page has used since Oct 19 */
export const SHIP_IDS = { src: 'ais-live', layer: 'ais-live-ships' }
const REFRESH_MS = 60_000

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
  return ships.map(s => ({
    type: 'Feature' as const,
    geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] },
    properties: {
      mmsi: s.mmsi, kind: s.kind, name: s.name ?? '', icon: liveShipIconId(s.kind), rotate: shipRotation(s.heading, s.cog),
      scale: shipScale(s.len), sog: s.sog ?? -1, nav: s.nav ?? -1,
    },
  }))
}

export function useLiveShips({ mapRef, mapReady, on, popupRef, dotRef, onCount, onResting }: Opts) {
  const state = useRef<{ area: Area | null; ships: ViewShip[]; at: string | null; asking: AbortController | null }>({
    area: null, ships: [], at: null, asking: null,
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
        if (map.getLayer(SHIP_IDS.layer)) map.removeLayer(SHIP_IDS.layer)
        if (map.getSource(SHIP_IDS.src)) map.removeSource(SHIP_IDS.src)
      } catch { /* ignore */ }
      s.area = null
      s.ships = []
      onCount(0)
      onResting?.(null)
      publishTraffic({ ships: [], openShip: null })
      return
    }

    /** The pop-up of a ship, at a place (the flat icon's, or where a 3D ship was clicked) */
    const openShip = async (mmsi: string, coords: [number, number]) => {
      const v = s.ships.find(x => x.mmsi === mmsi)
      if (!v) return
      const basic: LiveShipProps = {
        mmsi, name: v.name, kind: v.kind, sog: v.sog, cog: v.cog, heading: v.heading, nav: v.nav, dest: null, area: null, seen: null, len: v.len,
      }
      // its Follow button keeps it in the middle of the map (components/map/useFollow.ts)
      const follow = followButtonHtml('ship', mmsi, v.name || `MMSI ${mmsi}`)
      const { default: ml } = await import('maplibre-gl')
      if (popupRef.current) { popupRef.current.remove(); popupRef.current = null }
      // closed by the map's own click handler (page.tsx), as the planes' are: with closeOnClick, the click on a 3D ship
      // that opened it reached the map just after and closed it at once
      const popup = new ml.Popup({ closeButton: true, closeOnClick: false, offset: 12, className: 'wp-map-popup' })
        .setLngLat(coords)
        .setHTML(dotRef.current(liveShipPopupHtml(basic) + follow, coords, undefined, 'sea'))
        .addTo(map)
      popupRef.current = popup
      try {
        const res = await fetch(`${API_URL}/api/v1/maritime/ship/${mmsi}`)
        if (!res.ok || popupRef.current !== popup) return
        const d = await res.json() as { ship?: LiveShipProps }
        if (popupRef.current !== popup || !d.ship) return
        popup.setHTML(dotRef.current(liveShipPopupHtml({ ...basic, ...d.ship }) + follow, coords, undefined, 'sea'))
      } catch { /* the pop-up keeps what it has */ }
    }

    const draw = async () => {
      if (disposed || !styleUsable(map)) return
      await Promise.all([MAP_ICON.shipTanker, MAP_ICON.shipCargo, MAP_ICON.shipPassenger, MAP_ICON.shipMilitary, MAP_ICON.shipOther].map(icon => ensureMapIcon(map, icon)))
      if (disposed || !styleUsable(map)) return
      const data = { type: 'FeatureCollection' as const, features: shipFeatures(s.ships) }
      const src = map.getSource(SHIP_IDS.src)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (src) { (src as any).setData(data); return }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      map.addSource(SHIP_IDS.src, { type: 'geojson', data: data as any })
      map.addLayer({
        id:     SHIP_IDS.layer,
        type:   'symbol',
        source: SHIP_IDS.src,
        layout: {
          'icon-image':              ['get', 'icon'],
          'icon-rotate':             ['get', 'rotate'],
          'icon-rotation-alignment': 'map',
          'icon-size': ['interpolate', ['linear'], ['zoom'],
            2, ['*', 0.22, ['get', 'scale']], 5, ['*', 0.36, ['get', 'scale']], 8, ['*', 0.56, ['get', 'scale']], 11, ['*', 0.8, ['get', 'scale']]],
          'icon-allow-overlap':      true,
          'icon-ignore-placement':   true,
        },
      })
      // after the basemap changes the layer is added again; its old handlers are still on the map
      offLayer(map, SHIP_IDS.layer)
      onLayer(map, 'mouseenter', SHIP_IDS.layer, () => { map.getCanvas().style.cursor = 'pointer' })
      onLayer(map, 'mouseleave', SHIP_IDS.layer, () => { map.getCanvas().style.cursor = '' })
      onLayer(map, 'click', SHIP_IDS.layer, (e: AnyMap) => {
        const f = e.features?.[0]
        if (f) void openShip(String(f.properties?.mmsi ?? ''), f.geometry.coordinates as [number, number])
      })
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
      s.asking?.abort()
      if (moveTimer) clearTimeout(moveTimer)
      clearInterval(refresh)
      map.off('moveend', onMove)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, mapReady])
}
