/**
 * A country's story list (Dec 24, 2026). Dot, Dec 24, 2:31 PM ET: Sudan's page led its list with the 229-outlet story
 * of Catherine Pollard becoming the UN's caretaker Secretary-General, a Guyana story, while its own sentence named a
 * seven-outlet Sudan story as the most widely reported. The list took any story with one report placed in Sudan: one
 * Indian outlet's report of it was placed there. A Nepal story came in the same way (its Home Minister is Sudan
 * Gurung). Now another country's story is listed only when at least two of its reports are placed in the country.
 * The query ran on a local Postgres 16 (Dec 24): reports placed in Sudan per story 1, 3 and 2 for the three stories
 * below, and none counted for the other scopes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const rows: Array<Record<string, unknown>> = []
vi.mock('../lib/long-query', () => ({
  longQuery: vi.fn(async (_seconds: number, fn: (trx: unknown) => unknown) => fn({ raw: async () => ({ rows }) })),
}))
vi.mock('../lib/stories', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/stories')>()),
  signalsHaveStoryIds: async () => true,
}))

import { storyListSql, topStories, MIN_REPORTS_IN_COUNTRY } from '../routes/stories'

const hour = 3_600_000
function story(key: string, country: string, inCountry: number | null, category: string, title: string, hosts: string[]) {
  const urls = hosts.map(h => `https://${h}/news/${key}`)
  return {
    story_key: key, size: hosts.length, first_seen: new Date(Date.now() - 4 * hour).toISOString(),
    newest: new Date(Date.now() - hour).toISOString(), verified_at: new Date(Date.now() - hour).toISOString(),
    sev_rank: 3, place: country, country, in_country: inCountry, category, urls, recent_urls: urls,
    lead_id: key.replace(/0$/, '1'), title,
  }
}

const GUYANA = story('aaaaaaaa-0000-4000-8000-000000000000', 'GY', 1, 'geopolitics',
  'Catherine Pollard becomes first woman to lead United Nations as caretaker Secretary-General',
  ['abc.net.au', 'publico.pt', 'heraldo.es', 'metropoles.com', 'crhoy.com', 'cooperativa.cl'])
const SUDAN = story('bbbbbbbb-0000-4000-8000-000000000000', 'SD', 3, 'conflict',
  'Sudan accuses Ethiopia of cross-border drone strikes', ['sudantribune.com', 'aa.com.tr', 'dabangasudan.org'])
const EGYPT = story('cccccccc-0000-4000-8000-000000000000', 'EG', 2, 'geopolitics',
  'Cairo hosts talks on ending the war in Sudan', ['ahram.org.eg', 'youm7.com', 'sudanakhbar.com', 'alarabiya.net'])

describe("a country's story list (Dec 24, 2026)", () => {
  beforeEach(() => { rows.splice(0, rows.length, GUYANA, SUDAN, EGYPT) })

  it('needs two reports placed in the country to list a story placed elsewhere', async () => {
    expect(MIN_REPORTS_IN_COUNTRY).toBe(2)
    const ids = (await topStories(12, 10, 'SD')).map(s => s.id)
    expect(ids).toContain(SUDAN.story_key)
    expect(ids).toContain(EGYPT.story_key)
    expect(ids).not.toContain(GUYANA.story_key)
    // the code in any case
    expect((await topStories(12, 10, 'sd')).map(s => s.id)).toEqual(ids)
  })

  it("keeps a country's own stories whatever their count there, and a topic's filter", async () => {
    // Guyana's list: the query returns only stories with a report placed there, each counted for Guyana
    rows.splice(0, rows.length, { ...GUYANA, in_country: 1 })
    expect((await topStories(12, 10, 'GY')).map(s => s.id)).toEqual([GUYANA.story_key])
    rows.splice(0, rows.length, GUYANA, SUDAN, EGYPT)
    expect((await topStories(12, 10, 'SD', undefined, 'conflict')).map(s => s.id)).toEqual([SUDAN.story_key])
  })

  it('leaves the world list as it was', async () => {
    const ids = (await topStories(12, 10)).map(s => s.id)
    expect(ids).toEqual(expect.arrayContaining([GUYANA.story_key, SUDAN.story_key, EGYPT.story_key]))
  })
})

describe('the query behind it', () => {
  it("takes the country's code first, in a one-row pick, and counts each story's reports placed there", () => {
    const sql = storyListSql(true, 'country')
    expect(sql.indexOf('pick AS (SELECT ?::bpchar AS code)')).toBeGreaterThan(0)
    expect(sql.indexOf('?')).toBe(sql.indexOf('pick AS (SELECT ?') + 'pick AS (SELECT '.length)
    expect(sql).toContain('country_code = (SELECT code FROM pick) AND ')
    expect(sql).toContain('count(*) FILTER (WHERE country_code = (SELECT code FROM pick))::int')
    expect(sql).toContain('f.in_country')
    expect(storyListSql(false, 'country')).toContain('country_code = (SELECT code FROM pick) AND ')
  })

  it('counts nothing for the other scopes, which keep their bindings', () => {
    for (const scope of [undefined, 'week', 'countries', 'signals'] as const) {
      const sql = storyListSql(true, scope)
      expect(sql, scope).not.toContain('pick AS')
      expect(sql, scope).toContain('NULL::int')
      expect(sql, scope).toContain('f.in_country')
    }
  })
})
