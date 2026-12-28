import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('../logger', () => ({
  logger: { child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }) },
}))

import {
  periodOf, mergeHash, mergeList, digestOf, keepCounts, keptSets, copyKeptCounts, resetKeptCounts, COPY_EVERY_MS,
} from '../kept-counts'
import { pickupFields, pickupStatsKey, hourKey, keepReaderCounts, fastLaneStatsKey, LAG_BUCKET_NAMES, LAG_BUCKETS_MIN } from '../../sources/fast-lane'

/** A small stand-in for the knex calls the copy makes, over a Map of rows */
function fakeDb() {
  const rows = new Map<string, { name: string; period: string; counts: unknown; digest: string }>()
  const calls = { raw: 0, inserts: 0, countReads: 0 }
  const db = ((table: string) => {
    expect(table).toBe('kept_counts')
    let where: { name?: string; period?: string } = {}
    let names: string[] | null = null
    const q = {
      distinct: () => q,
      whereIn: (_c: string, list: string[]) => { names = list; return q },
      where: (w: { name: string; period: string }) => { where = w; return q },
      first: async (col: string) => {
        const r = rows.get(`${where.name}|${where.period}`)
        if (col === 'counts') calls.countReads++
        return r ? { [col]: col === 'counts' ? r.counts : r.digest } : undefined
      },
      insert: (row: { name: string; period: string; counts: string; digest: string }) => ({
        onConflict: () => ({
          merge: async () => {
            calls.inserts++
            rows.set(`${row.name}|${row.period}`, { name: row.name, period: row.period, counts: JSON.parse(row.counts), digest: row.digest })
          },
        }),
      }),
      then: (resolve: (v: unknown) => void) => {
        const seen = [...new Set([...rows.values()].map(r => r.name))].filter(n => !names || names.includes(n))
        resolve(seen.map(name => ({ name })))
      },
    }
    return q
  }) as unknown as import('knex').Knex
  Object.assign(db, { raw: async () => { calls.raw++ }, fn: { now: () => 'now()' } })
  return { db, rows, calls }
}

function fakeRedis(hashes: Record<string, Record<string, string>>, lists: Record<string, string[]> = {}) {
  return {
    hgetall: vi.fn(async (k: string) => ({ ...(hashes[k] ?? {}) })),
    lrange: vi.fn(async (k: string) => [...(lists[k] ?? [])]),
  } as unknown as import('ioredis').default
}

const NOW = Date.parse('2026-12-24T19:05:00Z')

describe('periodOf', () => {
  it('gives UTC hours and days, counted back', () => {
    expect(periodOf('hour', NOW)).toBe('2026122419')
    expect(periodOf('hour', NOW, 20)).toBe('2026122323')
    expect(periodOf('day', NOW)).toBe('20261224')
    expect(periodOf('day', NOW, 24)).toBe('20261130')
  })
})

describe('mergeHash', () => {
  it('keeps the larger number and Redis\'s newest text', () => {
    const m = mergeHash({ read: 500, found: 40, note: 'old', gone_from_redis: 7 }, { read: '420', found: '41', note: 'new', saved_min: '12.5' })
    expect(m).toEqual({ read: 500, found: 41, note: 'new', gone_from_redis: 7, saved_min: 12.5 })
  })
  it('stores numbers as numbers from nothing', () => {
    expect(mergeHash(null, { a: '3', b: '{"x":1}' })).toEqual({ a: 3, b: '{"x":1}' })
  })
})

describe('mergeList', () => {
  it('keeps the longer list', () => {
    expect(mergeList(['a', 'b', 'c'], ['a'])).toEqual(['a', 'b', 'c'])
    expect(mergeList(['a'], ['a', 'b'])).toEqual(['a', 'b'])
    expect(mergeList(null, ['x'])).toEqual(['x'])
  })
})

describe('digestOf', () => {
  it('ignores the order of a hash\'s fields, not a list\'s', () => {
    expect(digestOf({ a: '1', b: '2' })).toBe(digestOf({ b: '2', a: '1' }))
    expect(digestOf({ a: '1' })).not.toBe(digestOf({ a: '2' }))
    expect(digestOf(['a', 'b'])).not.toBe(digestOf(['b', 'a']))
  })
})

describe('the pickups', () => {
  it('adds a read\'s new articles and their waits to its lane', () => {
    expect(pickupFields('fast', 3, [0, 0, 2])).toEqual({ 'fast:new': 3, 'fast:0-2': 2, 'fast:5-10': 1 })
    expect(pickupFields('cycle', 2, [9, -1])).toEqual({ 'cycle:new': 2 })
    expect(pickupFields('next', 0, [])).toEqual({})
  })
  it('names a bucket for each of the timing note\'s', () => {
    expect(LAG_BUCKET_NAMES.length).toBe(LAG_BUCKETS_MIN.length)
    expect(LAG_BUCKET_NAMES.map(n => Number(n.split('-')[1]))).toEqual([...LAG_BUCKETS_MIN])
  })
  it('keys an hour as the fast lane does', () => {
    expect(hourKey(NOW)).toBe('2026122419')
    expect(pickupStatsKey('2026122419')).toBe('news-rss:pickup:h:2026122419')
  })
})

describe('copyKeptCounts', () => {
  beforeEach(() => {
    resetKeptCounts()
    keepReaderCounts()
  })

  it('registers the fast lane and the pickups by the hour', () => {
    const names = keptSets().map(s => [s.name, s.every, s.key('2026122419')])
    expect(names).toEqual(expect.arrayContaining([
      ['fast_lane', 'hour', fastLaneStatsKey('2026122419')],
      ['pickup', 'hour', pickupStatsKey('2026122419')],
    ]))
  })

  it('first takes what Redis still holds, then only the newest hours, writing only what changed', async () => {
    const { db, rows, calls } = fakeDb()
    const hashes: Record<string, Record<string, string>> = {
      [fastLaneStatsKey('2026122419')]: { read: '1200', found: '300' },
      [fastLaneStatsKey('2026121501')]: { read: '400' },                // 9 days back: the first copy reaches it
      [pickupStatsKey('2026122418')]: { 'fast:new': '80', 'fast:0-2': '30' },
    }
    const redis = fakeRedis(hashes)
    const first = await copyKeptCounts(db, redis, NOW, true)
    expect(calls.raw).toBe(1)
    expect(first.written).toBe(3)
    expect(rows.get('fast_lane|2026121501')?.counts).toEqual({ read: 400 })
    expect(rows.get('pickup|2026122418')?.counts).toEqual({ 'fast:new': 80, 'fast:0-2': 30 })

    // 10 minutes on: the same counts are not written again; a grown hour is, never lowering a count
    hashes[fastLaneStatsKey('2026122419')] = { read: '1300', found: '290' }
    const again = await copyKeptCounts(db, redis, NOW + COPY_EVERY_MS.hour)
    expect(again.looked).toBe(6)                                       // 3 hours for each of the two sets
    expect(again.written).toBe(1)
    expect(rows.get('fast_lane|2026122419')?.counts).toEqual({ read: 1300, found: 300 })
    expect(calls.raw).toBe(1)
  })

  it('leaves a period Redis no longer holds as it was stored', async () => {
    const { db, rows } = fakeDb()
    const hashes: Record<string, Record<string, string>> = { [pickupStatsKey('2026122419')]: { 'cycle:new': '5' } }
    const redis = fakeRedis(hashes)
    await copyKeptCounts(db, redis, NOW, true)
    delete hashes[pickupStatsKey('2026122419')]
    await copyKeptCounts(db, redis, NOW + COPY_EVERY_MS.hour, true)
    expect(rows.get('pickup|2026122419')?.counts).toEqual({ 'cycle:new': 5 })
  })

  it('copies day sets once an hour, from their own periods, and lists by their length', async () => {
    const { db, rows } = fakeDb()
    keepCounts({ name: 'test_days', every: 'day', key: d => `t:${d}`, from: 1, to: 2, firstTo: 3 })
    keepCounts({ name: 'test_list', every: 'day', kind: 'list', key: d => `l:${d}`, from: 1, to: 1, firstTo: 1 })
    const redis = fakeRedis({ 't:20261222': { s1: '{"graded":true}' } }, { 'l:20261223': ['a', 'b'] })
    await copyKeptCounts(db, redis, NOW, true)
    expect(rows.get('test_days|20261222')?.counts).toEqual({ s1: '{"graded":true}' })
    expect(rows.get('test_list|20261223')?.counts).toEqual(['a', 'b'])
    const soon = await copyKeptCounts(db, redis, NOW + COPY_EVERY_MS.hour)
    expect(soon.sets).toEqual(['fast_lane', 'pickup'])                // the day sets wait for their hour
    const hour = await copyKeptCounts(db, redis, NOW + COPY_EVERY_MS.day)
    expect(hour.sets).toEqual(expect.arrayContaining(['test_days', 'test_list']))
  })
})
