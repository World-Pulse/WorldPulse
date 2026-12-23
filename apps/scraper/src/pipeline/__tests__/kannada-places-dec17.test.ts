import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK'), set: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { indicPlaces, INDIC_PLACE_NAMES } = await import('../indic-places')
const { placesInText } = await import('../geo')
const { listedPlace } = await import('../entity-rules')

describe('Kannada places, Dec 17, 2026', () => {
  it('reads Brussels and Ladakh in Hosa Digantha headlines', () => {
    expect(indicPlaces('ಬ್ರಸೆಲ್ಸ್‌ನಲ್ಲಿ ಮೋದಿ–ಝೆಲೆನ್ಸ್ಕಿ ಭೇಟಿ: ರಷ್ಯಾ–ಉಕ್ರೇನ್ ನಡುವೆ ಶಾಂತಿ')[0]).toBe('Brussels')
    expect(indicPlaces('ಲಡಾಖ್ ತಲುಪಿದ ಟ್ಯಾಂಕ್')).toEqual(['Ladakh'])
  })
  it('reads a Kannada town with its case ending', () => {
    expect(indicPlaces('ಹೈದರಾಬಾದ್‌ನಲ್ಲಿ ಮಳೆ')).toEqual(['Hyderabad'])
  })
  it('only lists places the gazetteer knows', () => {
    for (const n of ['Brussels', 'Ladakh', 'Washington', 'London', 'Paris', 'Berlin', 'Moscow', 'Kyiv', 'Beijing', 'Tehran',
      'Kabul', 'Dhaka', 'Islamabad', 'Dubai', 'Gaza', 'Nepal', 'Sri Lanka', 'Afghanistan', 'United Kingdom', 'France', 'Germany',
      'Canada', 'Australia', 'Bhutan', 'Hyderabad', 'Kolkata', 'Pune', 'Telangana', 'Bihar', 'Gujarat', 'Rajasthan',
      'Uttar Pradesh', 'Andhra Pradesh', 'Punjab', 'Assam', 'West Bengal', 'Jammu and Kashmir', 'Shivamogga',
      'Ballari', 'Vijayapura']) {
      expect(INDIC_PLACE_NAMES).toContain(n)
      expect(placesInText(n)[0] === n || listedPlace(n) === n, n).toBe(true)
    }
  })
})
