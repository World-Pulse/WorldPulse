/**
 * The map's under-reported layer (Nov 30, 2026; lib/under-reported-layer.ts) and the layers a click goes through
 * (lib/map-scenery.ts).
 */
import { describe, it, expect } from 'vitest'
import { UNDER_COLORS, ordinal, underBrief, underColor, underCrises, underLabels, underLead, underShading } from '../under-reported-layer'
import { SCENERY, isScenery } from '../map-scenery'
import { UNDER_IDS } from '../../components/map/useUnderReportedLayer'

// The live list as it stood at 02:23 UTC on Nov 30, 2026 (first five)
const LIVE = [
  { rank: 1, code: 'SS', name: 'South Sudan', displaced: 3788010, outlets: 31, peoplePerOutlet: 122194,
    stories: [{ id: 's1', title: 'Clashes in Jonglei', outlets: 4, verified: false }, { id: 's2', title: 'Aid convoy attacked', outlets: 3, verified: true }] },
  { rank: 2, code: 'SD', name: 'Sudan', displaced: 12900343, outlets: 106, peoplePerOutlet: 121701, stories: [] },
  { rank: 3, code: 'SY', name: 'Syria', displaced: 10562346, outlets: 108, peoplePerOutlet: 97800 },
  { rank: 4, code: 'SO', name: 'Somalia', displaced: 4475716, outlets: 50, peoplePerOutlet: 89514 },
  { rank: 17, code: 'UA', name: 'Ukraine', displaced: 8962714, outlets: 888, peoplePerOutlet: 10093 },
]

describe('underColor', () => {
  it('shades by displaced people per outlet, brighter as coverage thins', () => {
    expect(underColor({ outlets: 888, peoplePerOutlet: 10093 })).toBe(UNDER_COLORS[0])
    expect(underColor({ outlets: 200, peoplePerOutlet: 20000 })).toBe(UNDER_COLORS[1])
    expect(underColor({ outlets: 50, peoplePerOutlet: 89514 })).toBe(UNDER_COLORS[2])
    expect(underColor({ outlets: 31, peoplePerOutlet: 122194 })).toBe(UNDER_COLORS[3])
    // no outlet at all: the most under-reported there can be
    expect(underColor({ outlets: 0, peoplePerOutlet: 0 })).toBe(UNDER_COLORS[3])
  })

  it('the shades rise in opacity, one per label', () => {
    const alpha = UNDER_COLORS.map(c => Number(c.match(/,([\d.]+)\)$/)![1]))
    expect([...alpha].sort((a, b) => a - b)).toEqual(alpha)
    expect(underLabels()).toEqual(['under 20,000', '20,000 to 50,000', '50,000 to 100,000', '100,000 and over'])
  })
})

describe('underCrises', () => {
  it('keeps the crises with a code and figures, once each, in rank order', () => {
    const list = underCrises([LIVE[2], { code: 'sd', name: 'Sudan', rank: 2, displaced: 1, outlets: 1, peoplePerOutlet: 1 }, LIVE[1],
      { code: 'XKX', name: 'Nowhere', rank: 9, displaced: 1, outlets: 1, peoplePerOutlet: 1 }, { code: 'ET', name: 'Ethiopia' }, null])
    expect(list.map(c => c.code)).toEqual(['SD', 'SY'])
    expect(underCrises(undefined)).toEqual([])
    expect(underShading(underCrises(LIVE)).map(r => r.iso)).toEqual(['SS', 'SD', 'SY', 'SO', 'UA'])
  })
})

describe('underLead', () => {
  it('names both of the first two when they are nearly tied', () => {
    expect(underLead(underCrises(LIVE))).toBe('Most under-reported: South Sudan and Sudan, nearly tied (0.4% apart)')
    expect(underLead(underCrises(LIVE.slice(2)))).toBe('Most under-reported: Syria')
    expect(underLead([])).toBeNull()
  })
})

describe('underBrief', () => {
  const crises = underCrises(LIVE)
  it("gives a crisis's place, its people per outlet, and its verified story first", () => {
    expect(underBrief(crises, 'ss')).toEqual({
      place: 'Most under-reported', headline: '122,194 displaced people per outlet', figures: '3.8 million displaced · 31 outlets',
      tiedWith: 'Sudan', story: { id: 's2', title: 'Aid convoy attacked', outlets: 3, verified: true },
    })
    expect(underBrief(crises, 'SD')).toMatchObject({ place: '2nd most under-reported', tiedWith: 'South Sudan', story: null })
    expect(underBrief(crises, 'SY')).toMatchObject({ place: '3rd most under-reported', tiedWith: null })
    expect(underBrief(crises, 'UA')).toMatchObject({ place: '5th most under-reported', figures: '9.0 million displaced · 888 outlets' })
  })

  it('says nothing of a country that is not on the list', () => {
    expect(underBrief(crises, 'FR')).toBeNull()
    expect(underBrief(crises, null)).toBeNull()
  })

  it('says so when no outlet reported on a crisis', () => {
    const quiet = underCrises([{ rank: 1, code: 'CF', name: 'Central African Republic', displaced: 1184301, outlets: 0, peoplePerOutlet: 0 }])
    expect(underBrief(quiet, 'CF')).toMatchObject({ headline: 'No outlet reported on it', figures: '1.2 million displaced · 0 outlets' })
  })

  it('ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '111th'])
  })
})

describe('the layers a click goes through to the country', () => {
  it('the shading layers, the travel advisories and the under-reported layer among them', () => {
    for (const id of ['country-risk-fill', 'econ-fill', 'pricemove-border', 'travel-fill', 'travel-border', UNDER_IDS.fill, UNDER_IDS.line, 'daynight-fill', 'commodity-regions']) {
      expect(isScenery(id), id).toBe(true)
    }
  })

  it("not the dots, ships and planes, whose click is their own", () => {
    for (const id of ['signal-points', 'signal-icons', 'clusters', 'adsb-aircraft', 'ships-live', 'overlay-storms', 'hazards-points', undefined]) {
      expect(isScenery(id), String(id)).toBe(false)
    }
    expect(SCENERY.source).toContain('under-reported-')
  })
})
