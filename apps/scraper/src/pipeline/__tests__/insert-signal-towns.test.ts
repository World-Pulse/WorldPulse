/**
 * The news reader's stories pinned at their country go to the bigger town list too (insert-signal.ts → wikidata-towns'
 * checkCountryPin, Dec 7, 2026 evening): until then only the other news reader's were looked at (index.ts), 23 from
 * noon to 7 PM ET of the thousands pinned at their country.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const row = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('../../lib/postgres', () => ({
  db: vi.fn(() => ({ insert: () => ({ returning: () => [row.value] }) })),
}))
vi.mock('../correlate', () => ({ correlateSignal: vi.fn().mockResolvedValue(null) }))
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock('../../lib/redis', () => ({ redis: { publish: vi.fn().mockResolvedValue(0) } }))
vi.mock('../../health', () => ({ recordSuccess: vi.fn().mockResolvedValue(undefined) }))
const checkCountryPin = vi.hoisted(() => vi.fn())
vi.mock('../wikidata-towns', () => ({ checkCountryPin }))

import { insertAndCorrelate } from '../insert-signal'

describe('insertAndCorrelate and the bigger town list', () => {
  beforeEach(() => { checkCountryPin.mockClear() })

  it('hands every stored story to the town list, which keeps those pinned at their country', async () => {
    row.value = { id: 'sig-ro', title: 'Floods: three dead', summary: 'Three people died in Tismana.', country_code: 'RO', location_name: 'Romania', created_at: new Date() }
    await insertAndCorrelate({ title: 'Floods: three dead', summary: 'Three people died in Tismana.', category: 'disaster', severity: 'high' }, { sourceId: 'src-1' })
    expect(checkCountryPin).toHaveBeenCalledTimes(1)
    expect(checkCountryPin).toHaveBeenCalledWith({ id: 'sig-ro', title: 'Floods: three dead', body: 'Three people died in Tismana.', countryCode: 'RO', name: 'Romania', category: 'disaster' })
  })

  it('hands it over with no country or place when the story has none (the town list leaves those out)', async () => {
    row.value = { id: 'sig-none', title: 'Markets fall', summary: null, country_code: null, location_name: null, created_at: new Date() }
    await insertAndCorrelate({ title: 'Markets fall', summary: 'Stocks fell.', category: 'economy' }, { sourceId: 'src-1' })
    expect(checkCountryPin).toHaveBeenCalledWith({ id: 'sig-none', title: 'Markets fall', body: 'Stocks fell.', countryCode: null, name: null, category: 'economy' })
  })
})
