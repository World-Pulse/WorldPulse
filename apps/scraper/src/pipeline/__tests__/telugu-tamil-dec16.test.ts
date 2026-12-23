/**
 * The Telugu and Tamil papers (Dec 16, 2026, night; Devon, 7:24 PM ET: "Can you do it tonight? If the server can handle it"):
 * the place their web address files a story under, as the Kannada, Malayalam, Marathi and Gujarati papers' since 6:42 PM
 * (hindi-places.ts), and more place names in the two scripts (local-names.ts TELUGU and TAMIL). The addresses and the
 * headlines are the day's own.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))

const { filedPlace } = await import('../../sources/news-rss')
const { withLocalNames } = await import('../local-names')

const paper = (language: string) => ({ id: `test-${language}`, name: 'Test', url: 'https://example.com/feed', category: 'world',
  countryCode: 'IN', language, defaultLat: 12.97, defaultLng: 77.59, defaultLocation: 'Bengaluru', reliability: 0.8 }) as never
const none = { lat: null, lng: null, locationName: null, countryCode: null }
const at = (language: string, link: string, named: Record<string, unknown> = none) => filedPlace(named as never, '', link, paper(language))

describe('Telugu papers by web address', () => {
  it('reads Eenadu\'s district pages, and a page named after its district', () => {
    expect(at('te', 'https://www.eenadu.net/telugu-news/districts/nellore-news/9/126229204').locationName).toBe('Nellore')
    expect(at('te', 'https://www.eenadu.net/telugu-news/districts/nizamabad-brs-public-meeting-in-banswada/535/126229148').locationName).toBe('Nizamabad')
    expect(at('te', 'https://www.eenadu.net/telugu-news/districts/karnataka-news/702/126229200').countryCode).toBe('IN')
    expect(at('te', 'https://www.eenadu.net/telugu-news/telangana/general/1899/126229300').locationName).toBe('Telangana')
    expect(at('te', 'https://www.eenadu.net/telugu-news/movies/general/0299/126229279').countryCode).toBeNull()
  })
  it('reads Andhra Jyothy\'s state and district pages', () => {
    expect(at('te', 'https://www.andhrajyothy.com/2026/telangana/hyderabad/hyderabad-metro-takeover-telangana-government-1586230.html').locationName).toMatch(/Hyderabad/)
    expect(at('te', 'https://www.andhrajyothy.com/2026/andhra-pradesh/srikakulam/a-clean-srikakulam-is-the-goal-1586277.html').locationName).toMatch(/Srikakulam/)
    expect(at('te', 'https://www.andhrajyothy.com/2026/andhra-pradesh/governance-needs-delivery-not-defense-1586250.html').locationName).toBe('Andhra Pradesh')
    expect(at('te', 'https://www.andhrajyothy.com/2026/navya/health-tips/winter-care-1586260.html').countryCode).toBeNull()
  })
  it('reads Namasthe Telangana\'s district pages, its sub-district pages as the state', () => {
    expect(at('te', 'https://www.ntnews.com/hyderabad/111-water-board-divisions-run-without-dedicated-managers-2585929').locationName).toMatch(/Hyderabad/)
    expect(at('te', 'https://www.ntnews.com/khammam/badradri-kothagudem/a-man-commits-suicide-in-sarapaka-2585780').locationName).toBe('Telangana')
    expect(at('te', 'https://www.ntnews.com/national/modi-overseas-events-face-quid-pro-quo-allegations-2585960').countryCode).toBeNull()
  })
  it('leaves Mana Telangana\'s breaking-news page, which carries films and banks too', () => {
    expect(at('te', 'https://www.manatelangana.news/telangana-breaking-news/actor-saran-shakthi-gets-married-1661470').countryCode).toBeNull()
  })
})

describe('Tamil papers by web address', () => {
  it('reads Dinamalar\'s and Dinakaran\'s district pages', () => {
    expect(at('ta', 'https://www.dinamalar.com/news/tamil-nadu-district-news-salem/jewellery-thief-gets-2-yrs-in-jail/4405612').locationName).toMatch(/Salem/)
    expect(at('ta', 'https://www.dinamalar.com/news/tamil-nadu-district-news-krishnagiri/smart-village-centre-inaugurated-at-soolagiri/4405700').locationName).toBe('Tamil Nadu')
    expect(at('ta', 'https://www.dinamalar.com/news/puducherry/police-news/4405650').locationName).toBe('Puducherry')
    expect(at('ta', 'https://www.dinakaran.com/district/kanniyakumari_171226_1/').locationName).toMatch(/Kanyakumari/)
  })
  it('reads Dinamani\'s editions by district, its Delhi edition as Delhi', () => {
    expect(at('ta', 'https://www.dinamani.com/all-editions/edition-coimbatore/tiruppur/2026/Dec/16/theft-of-soil-at-a-cemetery-in-tiruppur').locationName).toBe('Tiruppur')
    expect(at('ta', 'https://www.dinamani.com/all-editions/edition-new-delhi/newdelhi/2026/Dec/16/air-quality-worsens-rising-to-287').locationName).toMatch(/Delhi/)
    expect(at('ta', 'https://www.dinamani.com/virudhunagar/2026/Dec/16/burnt-young-woman-dies').locationName).toBe('Tamil Nadu')
    expect(at('ta', 'https://www.dinamani.com/india/2026/Dec/16/supreme-court').countryCode).toBeNull()
  })
  it('leaves Maalai Malar\'s Tamil Nadu page, which carried Madhya Pradesh\'s and Kashmir\'s news', () => {
    expect(at('ta', 'https://www.maalaimalar.com/news/tamilnadu/tribal-women-punished-in-madhya-pradesh').countryCode).toBeNull()
  })
  it('takes the address\'s town where the words name only the state', () => {
    const tamilNadu = { lat: 11.13, lng: 78.66, locationName: 'Tamil Nadu', countryCode: 'IN' }
    expect(at('ta', 'https://www.dinamani.com/all-editions/edition-coimbatore/coimbatore/2026/Dec/16/car-overturns-near-valparai', tamilNadu).locationName).toBe('Coimbatore')
  })
})

describe('a news brief', () => {
  it('has no one place, whatever page it sits on', () => {
    expect(at('gu', 'https://www.divyabhaskar.co.in/local/gujarat/news/divya-bhaskar-morning-news-brief-pm-modi-brussels-india-europe-trade-deal-140006489.html').countryCode).toBeNull()
    expect(at('gu', 'https://www.divyabhaskar.co.in/local/gujarat/ahmedabad/news/flower-show-140006500.html').locationName).toMatch(/Ahmedabad/)
  })
})

describe('place names in the two scripts', () => {
  it('reads Dinamani\'s and Dinamalar\'s old spellings', () => {
    expect(withLocalNames('திருப்பூா் கல்லறைத் தோட்டத்தில் மண் திருட்டு', 'ta')).toContain('Tiruppur')
    expect(withLocalNames('கடலுார் நேருபவன் யாருக்கு? தீர்ப்பு ஒத்தி வைப்பு', 'ta')).toContain('Cuddalore')
  })
  it('reads Tamil Nadu\'s towns and the other states', () => {
    expect(withLocalNames('சேலத்தில் பீகார் வாலிபர் மாயம்', 'ta')).toContain('Salem, Tamil Nadu')
    expect(withLocalNames('தொடரும் நீர் திருட்டு - தேனி உள்ளிட்ட 5 மாவட்டங்கள் பாதிக்கும் அபாயம்', 'ta')).toContain('Tamil Nadu')
    expect(withLocalNames('சத்தீஸ்கரில் பழங்குடியினர் போராட்டம் வலுப்பது ஏன்?', 'ta')).toContain('Chhattisgarh')
    expect(withLocalNames('பிரான்ஸில் வேலைநிறுத்தம்', 'ta')).toContain('France')
  })
  it('leaves Tamil words that only begin like a place', () => {
    expect(withLocalNames('தேனிலவு சென்ற தம்பதி', 'ta')).not.toContain('Tamil Nadu')
    expect(withLocalNames('போப் பிரான்ஸிஸ் உரை', 'ta')).not.toContain('France')
  })
  it('reads Telangana\'s and Andhra Pradesh\'s towns', () => {
    expect(withLocalNames('ఖమ్మంలో ఖేలోఆర్చరీ పోటీలు షురూ', 'te')).toContain('Khammam')
    expect(withLocalNames('ఇంద్రకీలాద్రిపై మరోసారి బదిలీలు', 'te')).toContain('Vijayawada')
    expect(withLocalNames('కాజీపేట రైల్వే యూనిట్‌లో స్థానికులకే ఉద్యోగాలివ్వాలి', 'te')).toContain('Warangal')
    expect(withLocalNames('ముంబయి, దిల్లీల్లో సోదాలు', 'te')).toContain('Mumbai')
    expect(withLocalNames('న్యూఢిల్లీ: కేంద్రం కీలక నిర్ణయం', 'te')).toContain('New Delhi')
  })
  it('reads Nagarkurnool as Telangana\'s, not Kurnool, and leaves the Telugu words that only begin like a place', () => {
    const nagarkurnool = withLocalNames('నాగర్‌కర్నూల్ జిల్లాలో రోడ్డు ప్రమాదం', 'te')
    expect(nagarkurnool).toContain('Telangana')
    expect(nagarkurnool).not.toContain('Kurnool')
    expect(withLocalNames('కడపటి వార్తలు', 'te')).not.toContain('Andhra Pradesh')
    expect(withLocalNames('కడపలో భారీ వర్షం', 'te')).toContain('Andhra Pradesh')
    expect(withLocalNames('కర్ణాటక సంగీతం కచేరీ', 'te')).not.toContain('Karnataka')
    expect(withLocalNames('కర్ణాటకలో ఎన్నికలు', 'te')).toContain('Karnataka')
  })
})
