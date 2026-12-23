/**
 * The Bengali place names fix (Dec 18, 2026; Devon, 7:38 AM ET: "Proceed"): West Bengal's districts and towns, India's
 * states and cities and more of Bangladesh's places in Bengali (local-names.ts BN_DEC18), and the place a Bengali paper's
 * web address files a story under (hindi-places.ts bengaliAddressPlace). On 2,404 Bengali stories of Dec 17 and 18, the
 * share with no country went from 61% to 46%; 74 of 80 changed pins checked by hand were right. The other languages'
 * 5,850 stories of Dec 17 read as before. The headlines and addresses are the days' own.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))

const { filedPlace, inferGeo } = await import('../../sources/news-rss')
const { withLocalNames } = await import('../local-names')
const { bengaliAddressPlace, bengaliFiledPlace, HINDI_TOWNS } = await import('../hindi-places')

const paper = (countryCode: 'IN' | 'BD', language = 'bn') => ({ id: `test-${countryCode}`, name: 'Test', url: 'https://example.com/feed',
  category: 'world', countryCode, language, defaultLat: 22.57, defaultLng: 88.36, defaultLocation: 'Kolkata', reliability: 0.8 }) as never
const where = (title: string, summary = '', country: 'IN' | 'BD' = 'IN') => inferGeo(title, summary, paper(country))
const none = { lat: null, lng: null, locationName: null, countryCode: null }
const filed = (link: string, named: Record<string, unknown> = none, country: 'IN' | 'BD' = 'IN') =>
  filedPlace(named as never, '', link, paper(country))

describe('West Bengal in Bengali', () => {
  it('reads the coal mine at Chinakuri, in Kulti, as Asansol', () => {
    expect(where('চিনাকুড়ি খনিতে মৃতের পরিবারদের সঙ্গে দেখা করলেন মুখ্যমন্ত্রী, কী বার্তা দিলেন তিনি?').locationName).toBe('Asansol')
    expect(where('কুলটির খনির ঘটনায় মৃতের সংখ্যা বেড়ে দাঁড়াল ৩৩, খনিগর্ভে মিলল আরও ১৫টি দেহ').locationName).toBe('Asansol')
    expect(withLocalNames('পশ্চিম বর্ধমানের আসানসোলের কুলটির চিনাকুড়ি ৩ নম্বর কোলিয়ারিতে', 'bn')).toMatch(/^Asansol Asansol Asansol Asansol ৩ /u)
  })
  it('reads the districts and towns, as "Town, West Bengal" where the gazetteer has the town only with its state', () => {
    expect(where('পুরুলিয়ার অযোধ্যা রেঞ্জের চেমটাবুরু পাহাড়ে ওঠায় নিষেধাজ্ঞা বন দপ্তরের').locationName).toBe('Purulia')
    expect(where('কোচবিহার এমজেএন মেডিক্যাল কলেজের পাঁচ বিভাগে MD').locationName).toBe('Cooch Behar')
    expect(where('স্বাস্থ্যবিধি বজায় রাখতে মিষ্টি ব্যবসায়ীদের সমিতি ঝাড়গ্রামে').locationName).toBe('Jhargram')
    expect(where('‘কার্শিয়াং থেকে দার্জিলিং পর্যন্ত রোপওয়ে’, উত্তরবঙ্গ নিয়ে বড় পরিকল্পনা শুভেন্দুর').locationName).toBe('Kurseong')
    expect(where('বেআইনি ভাবে মজুত হাজার হাজার টন কয়লা, বাঁকুড়ায় গ্রেপ্তার পাচারচক্রের মূল পান্ডা').locationName).toBe('Bankura')
    expect(HINDI_TOWNS['bolpur, west bengal']).toMatchObject({ country: 'IN', region: 'West Bengal' })
    expect(withLocalNames('উত্তর ২৪ পরগনার বসিরহাটে', 'bn')).toBe('North 24 Parganas, West Bengal Basirhat, West Bengal')
    expect(withLocalNames('দক্ষিণ দিনাজপুরের বালুরঘাট', 'bn')).toMatch(/^Balurghat, West Bengal/)
    // Bangladesh's Dinajpur stays Bangladesh's
    expect(withLocalNames('দিনাজপুরের হিলি', 'bn')).toMatch(/^Dinajpur District/)
  })
  it('reads "বর্ধমান" (also "growing") only as the town', () => {
    expect(withLocalNames('বর্ধমানের মেমারিতে', 'bn')).toMatch(/^Bardhaman, West Bengal/)
    expect(withLocalNames('ক্রমবর্ধমান চাহিদা', 'bn')).toBe('ক্রমবর্ধমান চাহিদা')
    expect(withLocalNames('বর্ধমান চাহিদা বাড়ছে', 'bn')).toBe('বর্ধমান চাহিদা বাড়ছে')
  })
  it('leaves a paper\'s name and each country\'s north', () => {
    expect(withLocalNames('উত্তরবঙ্গ সংবাদ অনলাইন ডেস্কঃ', 'bn')).toBe('উত্তরবঙ্গ সংবাদ অনলাইন ডেস্কঃ')
  })
})

describe('India in Bengali', () => {
  it('reads the states and cities', () => {
    expect(where('রাজস্থানে আবার মুখ পুড়ল বিজেপির, ৪ জেলা পরিষদ হাতছাড়া', '', 'BD').locationName).toBe('Rajasthan')
    expect(where('আসাম দ্বিতীয় ফিলিস্তিনে পরিণত হয়েছে: কংগ্রেস বিধায়কের অভিযোগ', '', 'BD').locationName).toBe('Assam')
    expect(where('বাংলাদেশের সিনেমায় মুগ্ধ কেরালার মন্ত্রী, নির্মাতাকে বাড়িতে আমন্ত্রণ', '', 'BD').locationName).toBe('Kerala')
    expect(where('Kishanganj | রাতের অন্ধকারে ধারালো অস্ত্রের কোপ! বিয়ের ১০ দিনের মাথায় কিশনগঞ্জে নৃশংসভাবে খুন তরুণ').locationName).toBe('Kishanganj')
    expect(withLocalNames('অসমের মুখ্যমন্ত্রী', 'bn')).toBe('Assam মুখ্যমন্ত্রী')
    expect(withLocalNames('অসম লড়াই', 'bn')).toBe('অসম লড়াই')
  })
  it('reads a town after its state\'s name, not the state named first', () => {
    expect(where('স্বামী \'অক্ষম\', তাই অন্য পুরুষের থেকে গর্ভধারণের চাপ', 'উত্তরপ্রদেশের আগ্রায় স্বামী ও শ্বশুরবাড়ির লোকজনের বিরুদ্ধে').locationName).toBe('Agra')
    expect(where('পশ্চিমবঙ্গের মালদায় খুন').locationName).toBe('Malda')
    expect(where('বিহারের গোপালগঞ্জের এক কৃষক পরিবারে বড় হয়েছেন পঙ্কজ ত্রিপাঠী').countryCode).toBe('IN')
  })
  it('leaves the cricket and football sides, the bowler and the monasteries', () => {
    expect(where('নাহিদ রানাকে নিয়ে রাজস্থান পূর্ণাঙ্গ স্কোয়াডে রয়েছেন আর কারা?', '', 'BD').locationName).not.toBe('Rajasthan')
    expect(where('রানার দলের অধিনায়ক কে, জানাল রাজস্থান', '', 'BD').locationName).not.toBe('Rajasthan')
    expect(withLocalNames('আইপিএলের মিনি নিলামে ১৫ কোটি টাকায় রাজস্থান রয়্যালসে জায়গা পেয়েছে', 'bn')).not.toMatch(/Rajasthan/)
    expect(withLocalNames('রয়্যাল চ্যালেঞ্জার্স বেঙ্গালুরু দলে নিল', 'bn')).not.toMatch(/Bengaluru/)
    expect(withLocalNames('বেঙ্গালুরু এফসি\'র বিরুদ্ধে ৩-১ গোলে এগিয়ে গিয়েও', 'bn')).not.toMatch(/Bengaluru/)
    expect(withLocalNames('চেন্নাই সুপার কিংস', 'bn')).not.toMatch(/Chennai/)
    expect(withLocalNames('কেরালা ব্লাস্টার্স', 'bn')).not.toMatch(/Kerala/)
    expect(withLocalNames('ভুবনেশ্বর কুমার দলে', 'bn')).not.toMatch(/Bhubaneswar/)
    expect(withLocalNames('শালবন বিহারে খনন', 'bn')).not.toMatch(/Bihar/)
    expect(withLocalNames('কোচবিহারে বৃষ্টি', 'bn')).not.toMatch(/Bihar\b(?!,)/)
    // a match in the city is the city's
    expect(withLocalNames('বুধবার বেঙ্গালুরুতে দ্বিতীয় একদিনের ম্যাচে শ্রীলঙ্কাকে ৯৬ রানে হারিয়ে', 'bn')).toMatch(/Bengaluru/)
  })
  it('leaves a constituency before its member\'s title', () => {
    expect(where('‘মমতাকে মানসিক ভারসাম্যহীন বলেছিলেন মহুয়া’, হীরানন্দানি প্রসঙ্গ উসকে সাংসদকে বিঁধলেন কীর্তি',
      'লোকসভায় মহিলা সংরক্ষণ ও আসন পুনর্বিন্যাস বিলে ক্রস ভোট করেছেন বর্ধমান-দুর্গাপুরের সাংসদ কীর্তি আজাদ।').locationName).not.toBe('Bardhaman')
  })
})

describe('Bangladesh in Bengali', () => {
  it('reads the universities by their short names, but not a student of one', () => {
    expect(where('রাবিতে ‘বিজয় ফিস্টের’ খাবার খেয়ে অসুস্থ শতাধিক শিক্ষার্থী', '', 'BD').locationName).toBe('Rajshahi')
    expect(where('বিভিন্ন সংকটের মাঝেই হাবিপ্রবিতে বাড়ল ৪৩০ আসন', '', 'BD').countryCode).toBe('BD')
    expect(where('ঘাটাইলে নদীতে ডুবে জাবি শিক্ষার্থীসহ একই পরিবারের তিনজনের মৃত্যু',
      'টাঙ্গাইলের ঘাটাইল উপজেলায় ঝিনাই নদীতে গোসলে নেমে', 'BD').locationName).toBe('Tangail')
    expect(withLocalNames('জাবির হোসেন গ্রেপ্তার', 'bn')).toBe('জাবির হোসেন গ্রেপ্তার')
    expect(withLocalNames('রাবি নদীর জল', 'bn')).toBe('রাবি নদীর জল')
  })
  it('reads Dhaka\'s parts and the upazilas at their district towns', () => {
    expect(where('খিলগাঁওয়ে জাল টাকার কারখানা, গ্রেপ্তার ২', '', 'BD').locationName).toBe('Dhaka')
    expect(where('বাঁশখালীতে আগুনে পুড়লো বিএনপি নেতাসহ দুজনের বসতঘর', '', 'BD').locationName).toBe('Chittagong')
    expect(where('সূর্যের দেখা মিললেও কমেনি শীত, শ্রীমঙ্গলে তাপমাত্রা ৯.৫ ডিগ্রি', '', 'BD').locationName).toBe('Moulvibazar')
    expect(where('জাজিরা থানায় হামলার ঘটনায় আহত ৩০, পরিস্থিতি থমথমে', '', 'BD').locationName).toBe('Shariatpur')
    expect(withLocalNames('আল জাজিরার প্রতিবেদন', 'bn')).toBe('আল জাজিরার প্রতিবেদন')
    expect(withLocalNames('সোনারগাঁও হোটেলে বৈঠক', 'bn')).toBe('সোনারগাঁও হোটেলে বৈঠক')
    expect(withLocalNames('কুষ্টিয়ার মিরপুরে', 'bn')).toMatch(/^Kushtia (?!Dhaka)/)
  })
  it('reads the endings of a name that ends in a vowel', () => {
    expect(withLocalNames('দুবাইয়ের আদালত', 'bn')).toBe('Dubai আদালত')
    expect(withLocalNames('মোটরসাইকেল নিয়ে রাঙ্গুনিয়া থেকে কাপ্তাইয়ের শীলছড়ির পথে', 'bn')).toMatch(/Rangamati/)
  })
})

describe('Bengali papers by web address', () => {
  it('reads Ei Samay\'s West Bengal desks, and the district or town the slug names', () => {
    expect(bengaliAddressPlace('https://eisamay.com/west-bengal-news/bardhaman-news/kulti-mine-blast-update-new-boring-near-chinakuri-for-nitrogen-passing/200581049.cms')?.as).toBe('Asansol')
    expect(bengaliAddressPlace('https://eisamay.com/west-bengal-news/midnapore-news/chandrakona-police-serves-hot-tea-to-truck-drivers-at-night/200580000.cms')?.as).toBe('Medinipur')
    expect(bengaliAddressPlace('https://eisamay.com/west-bengal-news/24pargana-news/habra-youth-robbed-of-cash-and-mobile-after-fake-police-id/200580001.cms')?.as).toBe('West Bengal')
    expect(bengaliAddressPlace('https://eisamay.com/sports/cricket/a-female-spectator-kiss-for-abbas-ali-baig-in-1960/200580002.cms')).toBeNull()
  })
  it('reads the Kolkata, West Bengal and India pages, the Statesman\'s Kolkata page as the state\'s', () => {
    expect(bengaliAddressPlace('https://tv9bangla.com/west-bengal/jalpaiguri/police-still-investigating-sir-documents-even-after-supreme-court-1369000.html')?.as).toBe('Jalpaiguri, West Bengal')
    expect(bengaliAddressPlace('https://tv9bangla.com/west-bengal/paschim-medinipur/youth-arrested-in-ghatal-for-attempting-to-mortgage-fake-gold-1369001.html')?.as).toBe('Medinipur')
    expect(bengaliAddressPlace('https://tv9bangla.com/kolkata/fire-broke-out-at-strand-road-election-commission-office-1368900.html')?.as).toBe('Kolkata')
    expect(bengaliAddressPlace('https://www.sangbadpratidin.in/bengal/unnatural-death-of-a-teenager-in-nadia/pid/1477771/')?.as).toBe('Nadia, West Bengal')
    expect(bengaliAddressPlace('https://www.sangbadpratidin.in/india/assam-to-get-new-land-policy-in-10-days/pid/1477000/')?.as).toBe('Assam')
    expect(bengaliAddressPlace('https://www.sangbadpratidin.in/india/supreme-court-refuse-to-entertain-plea-on-election-commission-office-fire/pid/1479000/')?.as).toBe('India')
    // "mp-" is a member of parliament
    expect(bengaliAddressPlace('https://tv9bangla.com/india/mp-kirti-azad-targets-mp-mahua-moitra-1368901.html')?.as).toBe('India')
    expect(bengaliAddressPlace('https://www.dainikstatesmannews.com/kolkata/coldest-day-of-the-season-mercury-drops-to-12-8-degrees/208048')?.as).toBe('West Bengal')
    expect(bengaliAddressPlace('https://www.etvbharat.com/bn/state/no-body-found-even-at-pillar-number-51-where-are-the-workers-trapped-on-chinakuri-coal-mine-wbs26121702000')?.as).toBe('Asansol')
    expect(bengaliAddressPlace('https://www.etvbharat.com/bn/health/herbs-that-can-help-lower-high-blood-pressure-wbs26121705505')).toBeNull()
  })
  it('reads Bangladesh\'s pages, and its divisions\' and districts\'', () => {
    expect(bengaliAddressPlace('https://www.ajkerpatrika.com/bangladesh/barisal/ajpbbtfe077xg')?.as).toBe('Barisal')
    expect(bengaliAddressPlace('https://www.ajkerpatrika.com/bangladesh/pirojpur/ajp76hsekkjki')?.as).toBe('Pirojpur')
    expect(bengaliAddressPlace('https://www.ajkerpatrika.com/international/india/ajpdf9akwh5s3')?.as).toBe('India')
    expect(bengaliAddressPlace('https://www.prothomalo.com/bangladesh/district/0cti6ieho2')?.as).toBe('Bangladesh')
    expect(bengaliAddressPlace('https://www.prothomalo.com/bangladesh/capital/8enxeukaud')?.as).toBe('Dhaka')
    expect(bengaliAddressPlace('https://bangla.bdnews24.com/samagrabangladesh/asj91aeos4')?.as).toBe('Bangladesh')
    expect(bengaliAddressPlace('https://www.channel24bd.tv/capital/article/365767/x')?.as).toBe('Dhaka')
  })
  it('leaves the pages that name no place', () => {
    for (const link of ['https://www.jugantor.com/national/1200727', 'https://www.dhakapost.com/country/506227',
      'https://www.banglanews24.com/saradesh/news/bd/1700663.details', 'https://bartamanpatrika.com/news/ventilation-fan-started-after-125-hours']) {
      expect(bengaliAddressPlace(link), link).toBeNull()
    }
  })
  it('pins by the address only where the words name no place, only the country, or only West Bengal', () => {
    const dhaka = { lat: 23.81, lng: 90.41, locationName: 'Dhaka', countryCode: 'BD' }
    const bangladesh = { lat: 23.81, lng: 90.41, locationName: 'Bangladesh', countryCode: 'BD' }
    const westBengal = { lat: 22.99, lng: 87.86, locationName: 'West Bengal', countryCode: 'IN' }
    const chattogram = 'https://www.dailyamardesh.com/bangladesh/chattogram/amdv2ntew6vb5'
    expect(filed(chattogram, none, 'BD').locationName).toBe('Chittagong')
    expect(filed(chattogram, bangladesh, 'BD').locationName).toBe('Chittagong')
    expect(filed(chattogram, dhaka, 'BD').locationName).toBe('Dhaka')
    expect(filed('https://tv9bangla.com/west-bengal/jalpaiguri/x-1369000.html', westBengal).locationName).toBe('Jalpaiguri')
    expect(bengaliFiledPlace('https://kolkata24x7.in/bangladesh/mujibnagar-bgb-helipad-sheikh-hasina/', 'India', 'IN')).toBeNull()
  })
})

describe('the other languages', () => {
  it('read as before: a town with no Hindi name adds none', () => {
    expect(withLocalNames('कोलकाता में आग', 'hi')).toMatch(/^Kolkata/)
    expect(withLocalNames('दुर्गापुर में हादसा', 'hi')).toMatch(/^Durgapur, West Bengal/)
    expect(withLocalNames('यह एक साधारण वाक्य है', 'hi')).toBe('यह एक साधारण वाक्य है')
  })
})
