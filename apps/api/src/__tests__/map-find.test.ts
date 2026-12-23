/**
 * The map's search box (Dec 9, 2026): what a typed text is compared on, how a fit is scored, and the flight numbers
 * as tickets show them (BA117 → BAW117 and SHT117).
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../lib/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }))

import { bestMatches, findKey, findQuery, foldedColumn, foldedScore, ticketCallsigns } from '../lib/map-find'
import { STANDING_DATA_URL, forgetRouteFiles } from '../lib/aircraft-route'

describe('what a typed text is compared on', () => {
  it('keeps capitals, letters and digits, without accents or spaces', () => {
    expect(findKey('Maersk Essen')).toBe('MAERSKESSEN')
    expect(findKey(' ba 117 ')).toBe('BA117')
    expect(findKey('G-XLEA')).toBe('GXLEA')
    expect(findKey('Côte d’Ivoire')).toBe('COTEDIVOIRE')
    expect(findKey(9811000)).toBe('9811000')
    expect(findKey(null)).toBe('')
  })
  it('asks for 2 letters or digits at least, 40 characters at most', () => {
    expect(findQuery('b')).toBeNull()
    expect(findQuery('--')).toBeNull()
    expect(findQuery('x'.repeat(41))).toBeNull()
    expect(findQuery('ba117')).toBe('BA117')
  })
  it('scores the same 3, starting with it 2, holding it 1 (3 characters or more)', () => {
    expect(foldedScore('BAW117', 'BAW117')).toBe(3)
    expect(foldedScore('BAW117', 'BAW1')).toBe(2)
    expect(foldedScore('MAERSKESSEN', 'ESSEN')).toBe(1)
    expect(foldedScore('MAERSKESSEN', 'EN')).toBe(0)
    expect(foldedScore('', 'BAW')).toBe(0)
  })
})

describe('the best fits', () => {
  const rows = [
    ['406a93', 'BAW117', 'G-XLEA', 10],
    ['406a94', 'BAW1171', 'G-XLEB', 50],
    ['3c6444', 'DLH4AB', 'D-AIZA', 30],
    ['abc123', 'SHT117', 'G-EUPA', 20],
  ]
  const cols = [{ index: 1, name: 'callsign' }, { index: 2, name: 'registration' }, { index: 0, name: 'hex' }]
  it('puts the same first, then the ones starting with it (the higher ranked first), and says what fitted', () => {
    const found = bestMatches(rows, cols, ['BAW117'], 8, r => Number(r[3]))
    expect(found.map(f => [f.row[0], f.score, f.on])).toEqual([['406a93', 3, 'callsign'], ['406a94', 2, 'callsign']])
    expect(bestMatches(rows, cols, ['DAIZA'], 8).map(f => [f.row[0], f.on])).toEqual([['3c6444', 'registration']])
    expect(bestMatches(rows, cols, ['406A93'], 8).map(f => [f.row[0], f.on])).toEqual([['406a93', 'hex']])
    // several ways to say it at once: a ticket's BA117 is BAW117 or SHT117
    expect(bestMatches(rows, cols, ['BAW117', 'SHT117'], 8).map(f => f.row[0]).slice(0, 2).sort()).toEqual(['406a93', 'abc123'])
    expect(bestMatches(rows, cols, ['BAW1'], 1)).toHaveLength(1)
    expect(bestMatches(rows, cols, ['Z'], 8)).toEqual([])
  })
  it('makes a column into keys once per snapshot', () => {
    const a = foldedColumn(rows, 1)
    expect(foldedColumn(rows, 1)).toBe(a)
    expect(a).toEqual(['BAW117', 'BAW1171', 'DLH4AB', 'SHT117'])
  })
})

describe('flight numbers as tickets show them', () => {
  it("reads each airline using the code from the airlines file, once", async () => {
    forgetRouteFiles()
    const f = vi.fn(async (url: string) => {
      expect(String(url)).toBe(`${STANDING_DATA_URL}/airlines/schema-01/airlines.csv`)
      return new Response('﻿Code,Name,ICAO,IATA,PositioningFlightPattern,CharterFlightPattern\nBAW,British Airways,BAW,BA,,\nSHT,BA CityFlyer,SHT,BA,,\nEZY,easyJet,EZY,U2,,\n1B,Abacus International,,1B,,\n', { status: 200 })
    }) as unknown as typeof fetch
    expect((await ticketCallsigns('BA117', f)).sort()).toEqual(['BAW117', 'SHT117'])
    expect(await ticketCallsigns('BA0117', f)).toContain('BAW117')
    expect(await ticketCallsigns('U21234', f)).toEqual(['EZY1234'])
    expect(await ticketCallsigns('1B100', f)).toEqual([])   // no ICAO code
    expect(await ticketCallsigns('BAW117', f)).toEqual([])  // already a call sign
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('gives nothing when the file can not be read', async () => {
    forgetRouteFiles()
    const down = vi.fn(async () => { throw new Error('offline') }) as unknown as typeof fetch
    expect(await ticketCallsigns('BA117', down)).toEqual([])
  })
})
