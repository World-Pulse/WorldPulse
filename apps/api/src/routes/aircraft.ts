/**
 * GET /api/v1/aircraft/live — military aircraft and emergency squawks now, from adsb.lol (ODbL 1.0), for the AI
 * tools and the developer API (Oct 19, 2026; lib/aircraft.ts); with scope=world, every plane in the map's view
 * with what matters about it (Dec 1, 2026).
 * GET /api/v1/aircraft/plane/:hex — one plane, its trail and, when its call sign has one, the route it is flying.
 */

import type { FastifyPluginAsync } from 'fastify'
import { aircraftStore, findAircraft, liveAircraft, trailOf, type AircraftStore } from '../lib/aircraft'
import { cleanCallsign, flightRoute, routeNow } from '../lib/aircraft-route'
import { boundedInt, parseView, thinToView, type View } from '../lib/map-view'
import { bestMatches, findQuery, ticketCallsigns } from '../lib/map-find'

export const AIRCRAFT_RATE_LIMIT_RPM = 60
/** The map asks again as it is moved */
export const AIRCRAFT_MAP_RATE_LIMIT_RPM = 120
export const PLANES_IN_VIEW_DEFAULT = 3_000
/** The map's search box: a few searches a reader types (Dec 9, 2026) */
export const FIND_RATE_LIMIT_RPM = 60
/** At most this many found */
export const FIND_LIMIT = 8
export const PLANES_IN_VIEW_MAX = 6_000

/** What the map gets for each plane: [hex, lng, lat, alt, track, speed, tier, type, callsign, vrate, why, seen] */
export const PLANE_VIEW_FIELDS = ['hex', 'lng', 'lat', 'alt', 'track', 'speed', 'tier', 'type', 'callsign', 'vrate', 'why', 'seen'] as const

/** The planes in the map's view, at most `limit`, as the map's compact rows */
export function planesInView(store: AircraftStore, view: View, limit: number): { rows: unknown[][]; inView: number } {
  const i: Record<string, number> = {}
  store.fields.forEach((f, n) => { i[f] = n })
  const { shown, inView } = thinToView(store.rows, view, limit, r => ({ lng: Number(r[i.lng!]), lat: Number(r[i.lat!]), rank: Number(r[i.rank!]) || 0 }))
  return { rows: shown.map(r => PLANE_VIEW_FIELDS.map(f => r[i[f]!] ?? null)), inView }
}

export const registerAircraftRoutes: FastifyPluginAsync = async (app) => {
  app.get('/live', {
    config: { rateLimit: { max: AIRCRAFT_MAP_RATE_LIMIT_RPM, timeWindow: '1 minute' } },
    schema: {
      tags: ['aircraft'],
      summary: 'Military aircraft and emergency squawks now; with scope=world, every plane in an area',
      description: 'Positions from adsb.lol (data under the ODbL 1.0: credit "adsb.lol"), read at most every 2 minutes. By default, military aircraft and emergency squawks worldwide, as objects. With scope=world: the world\'s airliners and freighters as well, inside bbox=west,south,east,north when given, as compact rows whose order fields gives, each with tier (3 emergency, 2 military or government, 1 wide-body, 0 other) and why it is lit up; when more than limit (default 3,000, at most 6,000) are inside, an even spread of the most notable. Aircraft in privacy programmes (PIA, LADD) are left out.',
      querystring: {
        type: 'object',
        properties: {
          scope: { type: 'string', enum: ['classic', 'world'] },
          bbox:  { type: 'string', maxLength: 120 },
          limit: { type: 'integer', minimum: 1, maximum: PLANES_IN_VIEW_MAX },
        },
      },
    },
  }, async (req, reply) => {
    const q = req.query as { scope?: string; bbox?: string; limit?: number }
    void reply.header('Cache-Control', 'public, max-age=60')
    if (q.scope === 'world') {
      const store = await aircraftStore().catch(err => { req.log.warn({ err }, '[aircraft] read failed'); return null })
      if (!store) {
        return reply.send({ at: null, source: 'adsb.lol', license: 'ODbL 1.0', total: 0, in_view: 0, shown: 0, counts: null, failed: ['all'], fields: PLANE_VIEW_FIELDS, planes: [] })
      }
      const { rows, inView } = planesInView(store, parseView(q.bbox), boundedInt(q.limit, PLANES_IN_VIEW_DEFAULT, 1, PLANES_IN_VIEW_MAX))
      return reply.send({
        at: store.at, source: 'adsb.lol', license: 'ODbL 1.0', total: store.counts.total, in_view: inView, shown: rows.length,
        counts: store.counts, failed: store.failed, fields: PLANE_VIEW_FIELDS, planes: rows,
      })
    }
    const snap = await liveAircraft().catch(err => { req.log.warn({ err }, '[aircraft] read failed'); return null })
    if (!snap) {
      return reply.send({ at: null, source: 'adsb.lol', license: 'ODbL 1.0', aircraft: [], counts: { military: 0, emergency: 0 }, failed: ['all'] })
    }
    return reply.send(snap)
  })

  app.get('/plane/:hex', {
    config: { rateLimit: { max: AIRCRAFT_MAP_RATE_LIMIT_RPM, timeWindow: '1 minute' } },
    schema: {
      tags: ['aircraft'],
      summary: 'One plane now: what it is, why it matters, its trail and the route its call sign flies',
      description: 'From the last read of adsb.lol (ODbL 1.0). The route is the one published for its call sign; plausible is true, with the leg flown now in from and to, only when the plane fits it (near one of its airports, or between two of them near the line joining them and heading for the next).',
      params: { type: 'object', properties: { hex: { type: 'string', pattern: '^[0-9a-f]{6}$' } }, required: ['hex'] },
    },
  }, async (req, reply) => {
    const { hex } = req.params as { hex: string }
    const found = await findAircraft(hex).catch(() => null)
    void reply.header('Cache-Control', 'public, max-age=30')
    if (!found) return reply.code(404).send({ success: false, error: 'Not in the last read of adsb.lol' })
    const { store, plane } = found
    const callsign = cleanCallsign(plane.callsign)
    const [trail, route] = await Promise.all([
      trailOf(hex).catch(() => []),
      callsign && plane.alt !== 'ground' ? flightRoute(callsign).catch(() => null) : Promise.resolve(null),
    ])
    return reply.send({
      success: true, at: store.at, source: 'adsb.lol', license: 'ODbL 1.0',
      plane, trail, route: route ? routeNow(route, plane.lat, plane.lng, plane.track) : null,
    })
  })

  app.get('/find', {
    config: { rateLimit: { max: FIND_RATE_LIMIT_RPM, timeWindow: '1 minute' } },
    schema: {
      tags: ['aircraft'],
      summary: 'Find a plane anywhere by its call sign, flight number, registration or transponder code',
      description: 'Searches every plane in the last read of adsb.lol (ODbL 1.0). q is a call sign (BAW117), a flight number as a ticket shows it (BA117, for each airline using that code), a registration (G-XLEA) or a transponder code (406a93). Up to 8 planes, the best fits first; on says what fitted.',
      querystring: { type: 'object', properties: { q: { type: 'string', maxLength: 40 } }, required: ['q'] },
    },
  }, async (req, reply) => {
    const query = findQuery((req.query as { q?: string }).q)
    if (!query) return reply.code(400).send({ success: false, error: 'Type at least 2 letters or digits' })
    void reply.header('Cache-Control', 'public, max-age=30')
    const store = await aircraftStore().catch(() => null)
    if (!store) return reply.send({ at: null, query, planes: [] })
    const i: Record<string, number> = {}
    store.fields.forEach((f, n) => { i[f] = n })
    const queries = [query, ...(await ticketCallsigns(query))]
    const found = bestMatches(store.rows, [
      { index: i.callsign!, name: 'callsign' }, { index: i.reg!, name: 'registration' }, { index: i.hex!, name: 'hex' },
    ], queries, FIND_LIMIT, r => Number(r[i.rank!]) || 0)
    return reply.send({
      at: store.at, query,
      planes: found.map(({ row, on }) => ({
        hex: row[i.hex!], callsign: row[i.callsign!] ?? null, reg: row[i.reg!] ?? null, type: row[i.type!] ?? null,
        operator: row[i.operator!] ?? null, lng: row[i.lng!], lat: row[i.lat!], alt: row[i.alt!] ?? null, on,
      })),
    })
  })

}
