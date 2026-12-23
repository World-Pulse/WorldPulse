/**
 * Draws the World Map's newer layers (lib/map-overlays.ts) on the map: one
 * GeoJSON source and one circle layer each, a popup on click, a reload while
 * on. The map page says which are on; this keeps MapLibre in step.
 */

import { OVERLAYS, type OverlayKey } from '@/lib/map-overlays'
import { onLayer, offLayer, styleUsable, whenStyleUsable } from '@/lib/map-utils'
import { publishTraffic } from '@/lib/traffic-store'
import type { PreparedSats } from '@/lib/map-satellites'

export interface OverlayHooks {
  /** The API's base address */
  apiUrl: string
  /** Show a popup at a place (the page keeps one popup at a time), with the dot's own properties and its layer */
  popup: (lngLat: unknown, html: string, props?: Record<string, unknown>, key?: OverlayKey) => void
  /** How many points a layer shows (null: it couldn't load) */
  count: (key: OverlayKey, n: number | null) => void
  loading: (key: OverlayKey, on: boolean) => void
  fetchImpl?: typeof fetch
}

const sourceId = (key: OverlayKey) => `wp-overlay-${key}`
/** A layer's dots on the map (the 3D view hides the satellites' while it draws them itself) */
export const overlayLayerId = (key: OverlayKey) => `wp-overlay-${key}-dots`
const layerId = overlayLayerId

export class OverlayLayers {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private map: any
  private hooks: OverlayHooks
  private on = new Set<OverlayKey>()
  private timers = new Map<OverlayKey, ReturnType<typeof setInterval>>()
  /** Layers whose points move (satellites): placed again on this timer from what load() made ready */
  private ticks = new Map<OverlayKey, ReturnType<typeof setInterval>>()
  /** Bumped on every switch, so an answer that arrives after the layer was switched off is dropped */
  private turn = new Map<OverlayKey, number>()

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(map: any, hooks: OverlayHooks) {
    this.map = map
    this.hooks = hooks
  }

  set(key: OverlayKey, on: boolean): void {
    if (on === this.on.has(key)) return
    this.turn.set(key, (this.turn.get(key) ?? 0) + 1)
    if (on) {
      this.on.add(key)
      void this.load(key)
      this.timers.set(key, setInterval(() => { void this.load(key) }, OVERLAYS[key].refreshMs))
    } else {
      this.on.delete(key)
      const t = this.timers.get(key)
      if (t) clearInterval(t)
      this.timers.delete(key)
      this.stopTick(key)
      this.remove(key)
      this.hooks.count(key, 0)
      this.hooks.loading(key, false)
      if (key === 'satellites') publishTraffic({ sats: null, satPicked: null })
    }
  }

  destroy(): void {
    for (const t of this.timers.values()) clearInterval(t)
    this.timers.clear()
    for (const t of this.ticks.values()) clearInterval(t)
    this.ticks.clear()
    for (const key of this.on) this.remove(key)
    if (this.on.has('satellites')) publishTraffic({ sats: null, satPicked: null })
    this.on.clear()
  }

  private async load(key: OverlayKey): Promise<void> {
    const def = OVERLAYS[key]
    const turn = this.turn.get(key)
    this.hooks.loading(key, true)
    try {
      // files in public/ come from the site itself, the rest from the API
      const res = await (this.hooks.fetchImpl ?? fetch)(`${def.base === 'site' ? '' : this.hooks.apiUrl}${def.path}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      const live = def.live
      if (live) {
        const prepared = await live.prepare(json, this.hooks.fetchImpl ?? fetch)
        if (this.turn.get(key) !== turn || !this.on.has(key)) return
        // the 3D view draws the same satellites at their height when the map is tilted (components/map/traffic3d.ts),
        // and a click on one there opens the same pop-up as its flat dot, where the click was
        if (key === 'satellites') {
          publishTraffic({
            sats: prepared as PreparedSats,
            openSat: (norad, at) => {
              if (this.turn.get(key) !== turn || !this.on.has(key)) return
              const found = live.one ? live.one(prepared, norad, new Date()) : live.at(prepared, new Date()).find(f => Number(f.properties?.norad) === norad)
              if (found?.properties) this.hooks.popup(at, def.popup(found.properties), found.properties, key)
            },
          })
        }
        const place = (force = false) => {
          if (this.turn.get(key) !== turn || !this.on.has(key)) return
          // while the 3D view draws them (components/map/useTraffic3D.ts hides the flat layer), placing them here is work for nothing
          if (!force && this.hidden(key)) return
          const now = live.at(prepared, new Date())
          this.draw(key, now)
          return now.length
        }
        whenStyleUsable(this.map, () => { place(true) })
        this.hooks.count(key, live.total ? live.total(prepared) : live.at(prepared, new Date()).length)
        this.stopTick(key)
        this.ticks.set(key, setInterval(() => { if (styleUsable(this.map)) place() }, live.everyMs))
        // then the rest (the satellites' constellations), when they've come
        if (live.more) {
          live.more(prepared, this.hooks.fetchImpl ?? fetch).then(total => {
            if (this.turn.get(key) !== turn || !this.on.has(key)) return
            this.hooks.count(key, total)
            if (key === 'satellites') publishTraffic({ sats: prepared as PreparedSats })
          }).catch(err => console.warn(`[map][${key}] more:`, err))
        }
        return
      }
      const features = def.toFeatures(json)
      if (this.turn.get(key) !== turn || !this.on.has(key)) return
      whenStyleUsable(this.map, () => {
        if (this.turn.get(key) !== turn || !this.on.has(key)) return
        this.draw(key, features)
      })
      this.hooks.count(key, features.length)
    } catch (err) {
      console.warn(`[map][${key}]`, err)
      if (this.turn.get(key) === turn) this.hooks.count(key, null)
    } finally {
      if (this.turn.get(key) === turn) this.hooks.loading(key, false)
    }
  }

  /** Whether a layer is there and hidden (the 3D view draws the satellites while it hides their flat dots) */
  private hidden(key: OverlayKey): boolean {
    try { return !!this.map?.getLayer?.(layerId(key)) && this.map.getLayoutProperty(layerId(key), 'visibility') === 'none' } catch { return false }
  }

  private stopTick(key: OverlayKey): void {
    const t = this.ticks.get(key)
    if (t) clearInterval(t)
    this.ticks.delete(key)
  }

  private draw(key: OverlayKey, features: unknown[]): void {
    const map = this.map
    const def = OVERLAYS[key]
    const data = { type: 'FeatureCollection', features }
    const source = map.getSource(sourceId(key))
    if (source) { source.setData(data); return }
    map.addSource(sourceId(key), { type: 'geojson', data })
    const size = ['coalesce', ['get', 'size'], 0]
    map.addLayer({
      id: layerId(key),
      type: 'circle',
      source: sourceId(key),
      // sized circles: the small ones on top, so each stays clickable
      ...(def.sized ? { layout: { 'circle-sort-key': ['-', 1, size] } } : {}),
      paint: {
        // a point may carry its own colour (a plant's status), else the layer's
        'circle-color': ['coalesce', ['get', 'color'], def.color],
        'circle-opacity': def.sized ? 0.45 : 0.85,
        'circle-radius': def.sized
          // the circle's area follows the count: "size" is its square root, 0 to 1
          ? ['interpolate', ['linear'], ['zoom'], 1, ['+', 3, ['*', 22, size]], 5, ['+', 4, ['*', 40, size]]]
          : def.bySeverity
            ? ['match', ['get', 'severity'], 'critical', 8, 'high', 6.5, 'medium', 5.5, 4.5]
            : ['interpolate', ['linear'], ['zoom'], 1, 4, 6, 6.5],
        'circle-stroke-color': def.sized ? def.color : 'rgba(8,12,20,0.9)',
        'circle-stroke-width': def.sized ? 1 : 1.5,
      },
    })
    onLayer(map, 'mouseenter', layerId(key), () => { map.getCanvas().style.cursor = 'pointer' })
    onLayer(map, 'mouseleave', layerId(key), () => { map.getCanvas().style.cursor = '' })
    onLayer(map, 'click', layerId(key), (e: { features?: Array<{ properties?: Record<string, unknown> }>; lngLat: unknown }) => {
      const props = e.features?.[0]?.properties
      if (props) this.hooks.popup(e.lngLat, def.popup(props), props, key)
    })
  }

  private remove(key: OverlayKey): void {
    const map = this.map
    try {
      offLayer(map, layerId(key))
      if (map.getLayer(layerId(key))) map.removeLayer(layerId(key))
      if (map.getSource(sourceId(key))) map.removeSource(sourceId(key))
    } catch { /* the map may be gone */ }
  }
}
