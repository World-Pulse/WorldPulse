/**
 * A story's headline in English when one of its recent reports is (Dec 5, 2026; Devon: "The Fort Hood shooter's
 * execution, a US story with 135 outlets, is titled in Romanian, even though many of its reports are in English").
 * The lead was the most reliable verified report of the story's last 6 hours, whatever its language: Digi24's.
 * Run on a local Postgres 16 with the story's shape (an English, a Spanish, a German and a Romanian report in its last
 * 6 hours, the Romanian the most reliable), the lead is now the English one; a story with no English report is led
 * in its most common language (Spanish before a more reliable Portuguese report).
 */
import { describe, it, expect } from 'vitest'
import { storyListSql, leadOrderSql } from '../routes/stories'

const leadOrder = (sql: string) => {
  const leads = sql.slice(sql.indexOf('leads AS ('), sql.indexOf('SELECT f.story_key'))
  return leads.slice(leads.indexOf('ORDER BY'))
}

describe('the story list\'s lead (its headline)', () => {
  it('prefers a report in English, then one in the story\'s most common language, then a recent one, before reliability', () => {
    for (const scope of [undefined, 'week', 'country', 'countries', 'signals'] as const) {
      const sql = storyListSql(true, scope)
      const order = leadOrder(sql)
      const at = (part: string) => order.indexOf(part)
      expect(at('(m.title ~ ?) ASC'), scope).toBeGreaterThan(0)
      expect(at('m.location_name <> f.place) ASC'), scope).toBeGreaterThan(at('(m.title ~ ?) ASC'))
      // Dec 5, 2026, evening: English before recency (a recent French report led a story most of whose reports were
      // older and in English)
      expect(at("(m.language = 'en') DESC"), scope).toBeGreaterThan(at('m.location_name <> f.place) ASC'))
      expect(at('(m.language IS NOT DISTINCT FROM f.language) DESC'), scope).toBeGreaterThan(at("(m.language = 'en') DESC"))
      expect(at("(m.created_at >= f.newest - INTERVAL '6 hours') DESC"), scope).toBeGreaterThan(at('(m.language IS NOT DISTINCT FROM f.language) DESC'))
      expect(at("(m.status = 'verified') DESC"), scope).toBeGreaterThan(at("INTERVAL '6 hours'"))
      expect(at('m.reliability_score DESC'), scope).toBeGreaterThan(at("(m.status = 'verified') DESC"))
      // each member's language, and the story's most common
      expect(sql, scope).toContain('trim(s.language) AS language')
      expect(sql, scope).toContain('MODE() WITHIN GROUP (ORDER BY language)        AS language')
    }
    expect(storyListSql(false)).toContain("(m.language = 'en') DESC")
  })
})

describe('one headline order for the story list and the story page (leadOrderSql)', () => {
  it('is the list\'s, for any names', () => {
    const order = leadOrderSql('r', 'u.place', 'u.language', 'n.t')
    expect(order).toContain("(r.language = 'en') DESC")
    expect(order).toContain('(r.language IS NOT DISTINCT FROM u.language) DESC')
    expect(order).toContain("(r.created_at >= n.t - INTERVAL '6 hours') DESC")
    expect(order.indexOf("(r.language = 'en') DESC")).toBeLessThan(order.indexOf("INTERVAL '6 hours'"))
    expect(storyListSql(true)).toContain(leadOrderSql('m', 'f.place', 'f.language', 'f.newest'))
  })
})
