/**
 * The World Map's look (lib/map-style.ts): basemap modes, the recoloured dark
 * style and the switch between basemaps.
 */

import { describe, it, expect } from 'vitest'
import {
  toBasemapMode, recolorDarkStyle, applyBasemap, baseLayerIds, fallbackStyle,
  SEVERITY_COLOR, RANK_COLOR, SEVERITY_RANK, MAP_PALETTE, STREET_PALETTE, BUILDINGS_3D_ZOOM, streetLayers,
} from '../map-style'

describe('toBasemapMode', () => {
  it('accepts the three basemaps and reads old "terrain" links as dark', () => {
    expect(toBasemapMode('dark')).toBe('dark')
    expect(toBasemapMode('night')).toBe('night')
    expect(toBasemapMode('satellite')).toBe('satellite')
    expect(toBasemapMode('terrain')).toBe('dark')
    expect(toBasemapMode('anything')).toBeNull()
    expect(toBasemapMode(undefined)).toBeNull()
  })
})

describe('severity palette', () => {
  it('gives high and medium clearly different colours (they were nearly the same)', () => {
    expect(SEVERITY_COLOR.high).not.toBe(SEVERITY_COLOR.medium)
    expect(SEVERITY_COLOR.high.toLowerCase()).toBe('#ff8a3d')
  })

  it('maps each rank to its severity colour', () => {
    for (const [sev, rank] of Object.entries(SEVERITY_RANK)) {
      expect(RANK_COLOR[rank]).toBe(SEVERITY_COLOR[sev])
    }
  })
})

describe('recolorDarkStyle', () => {
  const style = () => ({
    version: 8,
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': 'rgb(12,12,12)' } },
      { id: 'water', type: 'fill', paint: { 'fill-color': 'rgb(27,27,29)' } },
      { id: 'boundary_country_z0-4', type: 'line', paint: { 'line-color': 'grey' } },
      { id: 'place_country_major', type: 'symbol', layout: { 'text-field': '{name}' }, paint: {} },
      { id: 'place_state', type: 'symbol', layout: {}, paint: {} },
      { id: 'something_new', type: 'fill', paint: { 'fill-color': 'red' } },
    ],
  })

  it('paints land, water and borders in the WorldPulse palette', () => {
    const s = recolorDarkStyle(style())
    expect(s.layers[0].paint['background-color']).toBe(MAP_PALETTE.land)
    expect(s.layers[1].paint['fill-color']).toBe(MAP_PALETTE.water)
    expect(s.layers[2].paint['line-color']).toBe(MAP_PALETTE.boundaryCountry)
  })

  it('names places in English where it can, countries in quiet capitals', () => {
    const country = recolorDarkStyle(style()).layers[3]
    expect(country.layout['text-field'][0]).toBe('coalesce')
    expect(country.layout['text-transform']).toBe('uppercase')
    expect(country.paint['text-color']).toBe(MAP_PALETTE.labelCountry)
  })

  it('leaves region names out until zoomed in, and unknown layers alone', () => {
    const s = recolorDarkStyle(style())
    expect(s.layers[4].minzoom).toBe(5)
    expect(s.layers[5].paint['fill-color']).toBe('red')
  })
})

describe('applyBasemap', () => {
  function fakeMap(layers: Array<{ id: string; type: string }>) {
    const visibility = new Map<string, string>()
    return {
      visibility,
      getLayer: (id: string) => layers.find(l => l.id === id) ?? (id.startsWith('wp-imagery') ? { id, type: 'raster' } : undefined),
      setLayoutProperty: (id: string, _k: string, v: string) => { visibility.set(id, v) },
    }
  }
  const layers = [
    { id: 'background', type: 'background' },
    { id: 'water', type: 'fill' },
    { id: 'highway_minor', type: 'line' },
    { id: 'boundary_country_z5-', type: 'line' },
    { id: 'place_city', type: 'symbol' },
    { id: 'highway_name_other', type: 'symbol' },
  ]
  const ids = baseLayerIds({ layers })

  it('dark: the whole vector map, no imagery', () => {
    const map = fakeMap(layers)
    applyBasemap(map, 'dark', ids)
    expect(map.visibility.get('water')).toBe('visible')
    expect(map.visibility.get('highway_minor')).toBe('visible')
    expect(map.visibility.get('wp-imagery-night')).toBe('none')
    expect(map.visibility.get('wp-imagery-satellite')).toBe('none')
  })

  it('night: city lights with borders and place names on top, no fills or roads', () => {
    const map = fakeMap(layers)
    applyBasemap(map, 'night', ids)
    expect(map.visibility.get('wp-imagery-night')).toBe('visible')
    expect(map.visibility.get('water')).toBe('none')
    expect(map.visibility.get('highway_minor')).toBe('none')
    expect(map.visibility.get('highway_name_other')).toBe('none')
    expect(map.visibility.get('boundary_country_z5-')).toBe('visible')
    expect(map.visibility.get('place_city')).toBe('visible')
  })

  it('satellite: the imagery instead of the night lights', () => {
    const map = fakeMap(layers)
    applyBasemap(map, 'satellite', ids)
    expect(map.visibility.get('wp-imagery-satellite')).toBe('visible')
    expect(map.visibility.get('wp-imagery-night')).toBe('none')
  })
})

describe('fallbackStyle', () => {
  it('is a valid empty style with fonts, used when the vector map is unreachable', () => {
    const s = fallbackStyle()
    expect(s.version).toBe(8)
    expect(s.glyphs).toContain('openfreemap')
    expect(s.layers).toHaveLength(1)
  })
})

describe('street level (Nov 30, 2026)', () => {
  // OpenFreeMap's dark style as it was on Nov 30, 2026: its vector source and the layers the change touches
  const style = () => ({
    version: 8,
    sources: { ne2_shaded: { type: 'raster' }, openmaptiles: { type: 'vector' } },
    layers: [
      { id: 'background', type: 'background', paint: {} },
      { id: 'water', type: 'fill', paint: {} },
      { id: 'building', type: 'fill', minzoom: 12, paint: {} },
      { id: 'highway_minor', type: 'line', paint: {} },
      { id: 'highway_major_casing', type: 'line', paint: {} },
      { id: 'highway_major_inner', type: 'line', paint: {} },
      { id: 'highway_major_subtle', type: 'line', paint: {} },
      { id: 'highway_motorway_inner', type: 'line', paint: {} },
      { id: 'highway_name_other', type: 'symbol', layout: {}, paint: {} },
      { id: 'place_other', type: 'symbol', layout: {}, paint: {} },
      { id: 'place_country_major', type: 'symbol', layout: {}, paint: {} },
    ],
  })
  const byId = (s: { layers: Array<{ id: string }> }, id: string) => s.layers.find(l => l.id === id) as Record<string, any>

  it('keeps the world view as it was and brightens the streets as the zoom reaches street level', () => {
    const s = recolorDarkStyle(style())
    const minor = byId(s, 'highway_minor').paint['line-color']
    expect(minor).toEqual(['interpolate', ['linear'], ['zoom'], 12, MAP_PALETTE.roadMinor, 16, STREET_PALETTE.roadMinor])
    expect(byId(s, 'highway_major_inner').paint['line-color'][6]).toBe(STREET_PALETTE.roadMajor)
    expect(byId(s, 'highway_motorway_inner').paint['line-color'][6]).toBe(STREET_PALETTE.motorway)
    // the low-zoom roads keep their quiet colour
    expect(byId(s, 'highway_major_subtle').paint['line-color']).toBe(MAP_PALETTE.roadMajor)
    // street names grow readable; place names are untouched
    expect(byId(s, 'highway_name_other').paint['text-color'][6]).toBe(STREET_PALETTE.name)
    expect(byId(s, 'place_other').paint['text-color']).toBe(MAP_PALETTE.labelPlace)
  })

  it('stands the buildings at their height from zoom 15, right above the flat ones, and names landmarks under the place names', () => {
    const s = recolorDarkStyle(style())
    const ids = s.layers.map((l: { id: string }) => l.id)
    expect(ids.indexOf('building_3d')).toBe(ids.indexOf('building') + 1)
    expect(ids.indexOf('poi_landmark')).toBe(ids.indexOf('place_other') - 1)
    const b = byId(s, 'building_3d')
    expect(b).toMatchObject({ type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: BUILDINGS_3D_ZOOM })
    expect(JSON.stringify(b.paint['fill-extrusion-height'])).toContain('render_height')
    const poi = byId(s, 'poi_landmark')
    expect(poi).toMatchObject({ type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi' })
    expect(JSON.stringify(poi.filter)).toContain('place_of_worship')
    // made once, however often the style is recoloured
    expect(recolorDarkStyle(s).layers.filter((l: { id: string }) => l.id === 'building_3d')).toHaveLength(1)
  })

  it('adds nothing to a style without vector tiles or buildings (the fallback)', () => {
    expect(recolorDarkStyle(fallbackStyle()).layers.map((l: { id: string }) => l.id)).toEqual(['background'])
  })

  it('hides the buildings and landmarks over satellite and night imagery, as the other streets', () => {
    const s = recolorDarkStyle(style())
    const shown: Record<string, string> = {}
    const map = {
      getLayer: (id: string) => s.layers.find((l: { id: string }) => l.id === id),
      setLayoutProperty: (id: string, _k: string, v: string) => { shown[id] = v },
    }
    applyBasemap(map as never, 'satellite', baseLayerIds(s))
    expect(shown.building_3d).toBe('none')
    expect(shown.poi_landmark).toBe('none')
    expect(shown.place_other).toBe('visible')
    expect(streetLayers().map(l => l.id)).toEqual(['building_3d', 'poi_landmark'])
  })
})
