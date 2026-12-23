/**
 * The Kannada, Malayalam, Marathi and Gujarati papers' stories where their web address files them, as the Hindi ones'
 * (hindi-places.ts regionalFiledPlace, news-rss.ts filedPlace; Dec 16, 2026, Devon, 5:32 PM ET: "Read the place from the
 * web address ... For our Kannada, Malayalam, Marathi and Gujarati papers, as we now do for Hindi"). The addresses are the
 * day's own.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))

const { filedPlace, inferGeo } = await import('../../sources/news-rss')

const paper = (language: string) => ({ id: `test-${language}`, name: 'Test', url: 'https://example.com/feed', category: 'world',
  countryCode: 'IN', language, defaultLat: 12.97, defaultLng: 77.59, defaultLocation: 'Bengaluru', reliability: 0.8 }) as never
const none = { lat: null, lng: null, locationName: null, countryCode: null }
const at = (language: string, link: string, named: Record<string, unknown> = none) => filedPlace(named as never, '', link, paper(language))

describe('Kannada papers', () => {
  it('reads the district page', () => {
    expect(at('kn', 'https://www.vijayavani.net/district/mysuru/x').locationName).toMatch(/Mysuru|Mysore/)
    expect(at('kn', 'https://www.vijayavani.net/district/dakshinakannada/absconding-woman-arrested').locationName).toMatch(/Mangaluru|Mangalore/)
    expect(at('kn', 'https://www.prajavani.net/district/bengaluru-city/x').locationName).toMatch(/Bengaluru|Bangalore/)
    expect(at('kn', 'https://www.varthabharati.in/udupi/young-woman-goes-missing-2299092').locationName).toMatch(/Udupi/)
    expect(at('kn', 'https://www.varthabharati.in/DakshinaKannada/theft-at-a-temple').locationName).toMatch(/Mangaluru|Mangalore/)
    expect(at('kn', 'https://vijaykarnataka.com/news/vijayapura/x').locationName).toMatch(/Vijayapura/)
    expect(at('kn', 'https://vishwavani.news/karnataka/bengaluru-urban/x.html').locationName).toMatch(/Bengaluru|Bangalore/)
  })

  it('reads a district the gazetteer has no town for, and the state\'s pages, as the state', () => {
    for (const link of ['https://www.vijayavani.net/district/hassan/x', 'https://vishwavani.news/karnataka/chikkaballapur/x',
      'https://www.varthabharati.in/state/auto-driver-suicide-case-2299098', 'https://www.prajavani.net/news/karnataka-news/x']) {
      const g = at('kn', link)
      expect(g.countryCode, link).toBe('IN')
      expect(g.locationName, link).toMatch(/Karnataka/)
    }
  })

  it("leaves the national and world pages, and a story whose words name another country", () => {
    expect(at('kn', 'https://www.varthabharati.in/national/x-2299149').countryCode).toBeNull()
    expect(at('kn', 'https://www.varthabharati.in/international/x-2299139').countryCode).toBeNull()
    const abroad = { lat: 38.9, lng: -77.0, locationName: 'United States', countryCode: 'US' }
    expect(at('kn', 'https://www.vijayavani.net/district/udupi/x', abroad)).toEqual(abroad)
  })

  it("takes the address over a town in another state the words name, as the Hindi rule does", () => {
    const mumbai = inferGeo('Mumbai', '', paper('en'))
    expect(mumbai.countryCode).toBe('IN')
    expect(at('kn', 'https://www.vijayavani.net/district/dakshinakannada/x', mumbai).locationName).toMatch(/Mangaluru|Mangalore/)
  })
})

describe('Malayalam papers', () => {
  it('reads the district page', () => {
    expect(at('ml', 'https://www.mathrubhumi.com/thrissur/news/guruvayur-post-office-x').locationName).toMatch(/Thrissur/)
    expect(at('ml', 'https://www.mathrubhumi.com/ernakulam/news/x').locationName).toMatch(/Ernakulam/)
    expect(at('ml', 'https://www.mathrubhumi.com/pathanamthitta/news/x').locationName).toMatch(/Pathanamthitta/)
    expect(at('ml', 'https://www.mediaoneonline.com/kerala/alappuzha-son-stabbed-by-father-347745').locationName).toMatch(/Alappuzha/)
    expect(at('ml', 'https://www.asianetnews.com/kerala-news/x').locationName).toMatch(/Kerala/)
  })

  it('leaves pages that are no place', () => {
    for (const link of ['https://www.mathrubhumi.com/news/x', 'https://www.mathrubhumi.com/pravasi/x', 'https://www.asianetnews.com/local-news/x']) {
      expect(at('ml', link).countryCode, link).toBeNull()
    }
  })
})

describe('Marathi papers', () => {
  it('reads the town page, the capital as the city', () => {
    expect(at('mr', 'https://www.esakal.com/pune/rajgad-dam-project-x').locationName).toMatch(/Pune/)
    expect(at('mr', 'https://www.esakal.com/mumbai/five-year-old-organ-donation-x').locationName).toMatch(/Mumbai/)
    expect(at('mr', 'https://pudhari.news/maharashtra/vidarbha/nagpur/x').locationName).toMatch(/Nagpur/)
    expect(at('mr', 'https://pudhari.news/maharashtra/sangali/x').locationName).toMatch(/Sangli/)
    expect(at('mr', 'https://www.navarashtra.com/maharashtra/jalgaon-municipal-corporation-x').locationName).toMatch(/Jalgaon/)
    expect(at('mr', 'https://saamtv.esakal.com/maharashtra/kolhapur-wedding-x').locationName).toMatch(/Kolhapur/)
  })

  it("reads a region's desk as the state: Nashik's office files Dhule's news too", () => {
    for (const link of ['https://www.esakal.com/uttar-maharashtra/nashik/dhule-ambedkar-bus-station-protest',
      'https://www.esakal.com/marathwada/beed-malaria-office-scam', 'https://saamtv.esakal.com/mumbai-pune/x']) {
      const g = at('mr', link)
      expect(g.countryCode, link).toBe('IN')
      expect(g.locationName, link).toMatch(/Maharashtra/)
    }
  })
})

describe('Gujarati papers', () => {
  it('reads the district page, the capital as the city', () => {
    expect(at('gu', 'https://www.divyabhaskar.co.in/local/gujarat/ahmedabad/news/x.html').locationName).toMatch(/Ahmedabad/)
    expect(at('gu', 'https://www.divyabhaskar.co.in/local/gujarat/bhavnagar/sihor/news/x.html').locationName).toMatch(/Bhavnagar/)
    expect(at('gu', 'https://www.divyabhaskar.co.in/local/gujarat/gir-somnath/news/x.html').locationName).toMatch(/Somnath/)
    expect(at('gu', 'https://www.gujaratsamachar.com/news/baroda/x').locationName).toMatch(/Vadodara/)
    expect(at('gu', 'https://www.divyabhaskar.co.in/local/gujarat/patan/news/x.html').locationName).toMatch(/Gujarat/)
    expect(at('gu', 'https://www.etvbharat.com/gu/state/junagadh-water-crisis-gjs26121606908').locationName).toMatch(/Gujarat/)
  })

  it('leaves the sections that are no place', () => {
    expect(at('gu', 'https://www.gujaratsamachar.com/news/international/x').countryCode).toBeNull()
    expect(at('gu', 'https://www.gujaratmitra.in/news/mysterious-youth-abduction-in-bharuch').countryCode).toBeNull()
  })
})

describe('other languages', () => {
  it('reads no address for a language the list leaves out (Telugu and Tamil joined it the same night)', () => {
    expect(at('or', 'https://www.vijayavani.net/district/mysuru/x').countryCode).toBeNull()
    expect(at('pa', 'https://www.mathrubhumi.com/thrissur/news/x').countryCode).toBeNull()
  })
})
