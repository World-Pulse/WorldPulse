/**
 * Weather satellites on the map (Dec 1, 2026; lib/map-clouds.ts): NOAA's hourly mosaic of the geostationary
 * satellites, longwave infrared, redrawn so only the clouds show.
 */
import { describe, it, expect } from 'vitest'
import { NextRequest } from 'next/server'
import nextConfig from '../../../next.config.mjs'
import {
  cloudAlpha, cloudPixels, cloudsTileTemplate, cloudsTimeLabel, cloudsWmsUrl, latestCloudsTime, parseCloudsUrl, tileBbox,
  CLEAR_BELOW, FULL_FROM, MAX_ALPHA, NO_DATA,
} from '../map-clouds'

const HALF = 20_037_508.342789244

describe('tiles', () => {
  it('turns a map tile into its web mercator corners', () => {
    expect(tileBbox(0, 0, 0)).toEqual([-HALF, -HALF, HALF, HALF])
    const [w, s, e, n] = tileBbox(1, 1, 0)   // the north-east quarter
    expect([w, s, e, n].map(Math.round)).toEqual([0, 0, Math.round(HALF), Math.round(HALF)])
  })

  it("asks NOAA's map service for the mosaic's hour, 256 pixels square, as a see-through PNG", () => {
    const u = new URL(cloudsWmsUrl(1, 1, 0, '2026-11-30T16:00:00.000Z'))
    expect(u.origin + u.pathname).toBe('https://nowcoast.noaa.gov/geoserver/satellite/wms')
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: 'global_longwave_imagery_mosaic', FORMAT: 'image/png',
      TRANSPARENT: 'true', CRS: 'EPSG:3857', WIDTH: '256', HEIGHT: '256', TIME: '2026-11-30T16:00:00.000Z',
      BBOX: `0.00,0.00,${HALF.toFixed(2)},${HALF.toFixed(2)}`,
    })
  })

  it('reads its own tile addresses back, and nothing else', () => {
    const t = cloudsTileTemplate('2026-11-30T16:00:00.000Z').replace('{z}', '3').replace('{x}', '4').replace('{y}', '2')
    expect(parseCloudsUrl(t)).toEqual({ time: '2026-11-30T16:00:00.000Z', z: 3, x: 4, y: 2 })
    expect(parseCloudsUrl('wpclouds://2026-11-30T16%3A00%3A00.000Z/3/8/2')).toBeNull()   // x past the edge
    expect(parseCloudsUrl('wpclouds://yesterday/3/4/2')).toBeNull()
    expect(parseCloudsUrl('https://example.com/3/4/2')).toBeNull()
  })
})

describe('only the clouds', () => {
  it('leaves warm ground and sea see-through, and the coldest tops nearly opaque', () => {
    expect(cloudAlpha(75)).toBe(0)                         // the tropical sea (the mosaic's grey at 0°, 0° on Nov 30)
    expect(cloudAlpha(CLEAR_BELOW)).toBe(0)
    expect(cloudAlpha(170)).toBeGreaterThan(0.3)
    expect(cloudAlpha(170)).toBeLessThan(0.6)
    expect(cloudAlpha(FULL_FROM)).toBeCloseTo(MAX_ALPHA)
    expect(cloudAlpha(250)).toBeCloseTo(MAX_ALPHA)
  })

  it("leaves out the mosaic's fill beyond the satellites' view (255) and its own see-through edge", () => {
    expect(cloudAlpha(NO_DATA)).toBe(0)
    const px = new Uint8ClampedArray([
      240, 240, 240, 255,   // a cold cloud top
      240, 240, 240, 0,     // beyond the mosaic's edge
      255, 255, 255, 255,   // the fill
      80, 80, 80, 255,      // warm sea
    ])
    cloudPixels(px)
    expect(px[3]).toBe(Math.round(255 * MAX_ALPHA))
    expect(px[0]).toBe(255)
    expect([px[7], px[11], px[15]]).toEqual([0, 0, 0])
  })
})

describe('the newest hour', () => {
  it("reads the infrared mosaic's default time from the service's description", () => {
    const xml = `<Layer queryable="1"><Name>global_shortwave_imagery_mosaic</Name><Dimension name="time" default="2026-11-30T15:00:00Z" units="ISO8601">x</Dimension></Layer>
      <Layer queryable="1"><Name>global_longwave_imagery_mosaic</Name><Title>Global Satellite Longwave Imagery</Title>
      <Dimension name="time" default="2026-11-30T16:00:00Z" units="ISO8601" nearestValue="1">2026-11-30T10:00:00.000Z,2026-11-30T16:00:00.000Z</Dimension></Layer>`
    expect(latestCloudsTime(xml)).toBe('2026-11-30T16:00:00.000Z')
    expect(latestCloudsTime('<Layer><Name>other</Name></Layer>')).toBeNull()
  })

  it('says the hour and how long ago', () => {
    expect(cloudsTimeLabel('2026-11-30T16:00:00.000Z', Date.parse('2026-11-30T17:12:00Z'))).toBe('Clouds at 16:00 UTC, 72 minutes ago')
    expect(cloudsTimeLabel('2026-11-30T14:00:00.000Z', Date.parse('2026-11-30T17:12:00Z'))).toBe('Clouds at 14:00 UTC, 3 hours ago')
  })
})

describe("the site's security policies let the browser ask NOAA's map service", () => {
  it('in the pages\' policy', async () => {
    const list = await (nextConfig as { headers: () => Promise<Array<{ headers: Array<{ key: string; value: string }> }>> }).headers()
    const csp = list.flatMap(h => h.headers).filter(h => h.key === 'Content-Security-Policy').map(h => h.value)
    expect(csp.length).toBeGreaterThan(0)
    for (const value of csp) expect(value).toMatch(/connect-src[^;]*https:\/\/nowcoast\.noaa\.gov/)
  })

  it("in the middleware's, for the map and its embed", async () => {
    const { middleware } = await import('../../middleware')
    for (const path of ['/map', '/embed/map']) {
      const res = middleware(new NextRequest(`https://world-pulse.io${path}`))
      expect(res.headers.get('Content-Security-Policy') ?? '').toMatch(/connect-src[^;]*https:\/\/nowcoast\.noaa\.gov/)
    }
  })
})
