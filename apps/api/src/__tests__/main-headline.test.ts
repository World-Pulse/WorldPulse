/**
 * The headline rule for a story's page (Dec 13, 2026; Devon, 10:57 AM, item 9: "The held story-headline fix, turned
 * into a tested rule"; Dec 12, 5:14 PM: "test that a follow-up can't replace the headline describing the main
 * event"). Real headlines from the stories of Dec 13 (lib/main-headline.ts).
 */
import { describe, it, expect } from 'vitest'
import { isFollowUp, mainHeadline, rankHeadlines, isRealHeadline, sameEvent, isCountry, KEEP_OWN, type HeadlineReport } from '../lib/main-headline'

let n = 0
const r = (title: string, over: Partial<HeadlineReport> = {}): HeadlineReport => {
  n++
  return { id: `r${String(n).padStart(3, '0')}`, title, status: 'verified', language: 'en', createdAt: `2026-12-12T${String(n % 24).padStart(2, '0')}:00:00.000Z`, ...over }
}

describe('isFollowUp: headlines that follow the main event rather than say it', () => {
  it('knows the follow-ups, explainers and reactions that led the story list on Dec 13', () => {
    for (const t of [
      'Serbia: Smoke still rises over Barič a day after blasts kill 13 and injure 1,800',
      'What The Princess Diana ‘Revenge Dress’ Buyer Plans To Do With It',
      'Who Bought Princess Diana’s ‘Revenge Dress’? What We Know',
      'How X amplified Milwaukee mosque shooter’s video, manifesto',
      'From the archives: Don McLean on writing "American Pie"',
      'India, Canada announce trade deal: How do they each gain?',
      'Arab League Condoles With Somalia After Military Helicopter Crash Kills 13',
      'Trump condemns Milwaukee mosque shooting',
      'Pope prays for victims of devastating blast in Belgrade explosives factory',
      'Serbia factory blast: What we know and why it matters',
      'Fill in the blank in the quiz: Princess Diana\'s ______ sold for $7.2 million?!',
      'Two weeks after the floods, Bahia counts the cost',
    ]) expect(isFollowUp(t), t).toBe(true)
  })

  it('leaves the main events alone, the World Health Organization included', () => {
    for (const t of [
      "Massive blasts rock Serbia's Belgrade in defense factory explosion",
      'Princess Diana’s ‘revenge dress’ sells for record $7.2 million at auction',
      'US shooting: 2 dead at Milwaukee mosque',
      'Don McLean, singer of “American Pie,” dies at 81',
      'Belgian government resigns after budget talks fail',
      'WHO declares mpox a global health emergency',
      'Leaders pay homage to Parliament attack martyrs on 25th anniversary',
      'Plateau death toll rises to 102 as Tinubu orders security shake-up',
    ]) expect(isFollowUp(t), t).toBe(false)
  })

  it('a real headline: not GDELT\'s "<event> in <place>", a placeholder, a date or a roundup', () => {
    expect(isRealHeadline('Protest in Riyadh, Saudi Arabia')).toBe(false)
    expect(isRealHeadline('Untitled')).toBe(false)
    expect(isRealHeadline('December 12, 2026')).toBe(false)
    expect(isRealHeadline('Today in History: December 12')).toBe(false)
    expect(isRealHeadline('Belgian government resigns after budget talks fail')).toBe(true)
  })
})

// The Serbia blasts story (528 outlets on Dec 13): its page was its first verified report's, in Russian
// (filed under Serbia, as the live reports are: across two languages the rule needs that, or their places, to agree)
const PAGE = r('СМИ: на заводе неподалеку от Белграда прогремели взрывы', { language: 'ru', country: 'RS' })
const MAIN = [
  r("Massive blasts rock Serbia's Belgrade in defense factory explosion", { country: 'RS' }),
  r('Blasts at Serbian explosives plant kill 11, injure more than 1,700', { country: 'RS' }),
  r("Serbia's security council meets as death toll rises to 13 after huge factory blast injuring 1,800", { country: 'RS' }),
  r('Взрывы прогремели на заводе вблизи Белграда', { language: 'ru', country: 'RS' }),
]
const FOLLOW_UPS = [
  'Serbia: Smoke still rises over Barič a day after blasts kill 13 and injure 1,800',
  'Serbia factory blast: What we know and why it matters',
  'Pope prays for victims of devastating blast in Belgrade explosives factory',
  'How Serbia’s explosives factory blasts unfolded',
  'Serbia mourns 13 killed in factory blasts',
]

describe('mainHeadline: what the story\'s page leads with', () => {
  it('the Serbia blasts story: an English headline of the main event, not its Russian page\'s own nor a follow-up', () => {
    const pick = mainHeadline([PAGE, ...MAIN, ...FOLLOW_UPS.map(t => r(t))], PAGE.id)
    expect(pick).not.toBeNull()
    expect(MAIN.map(m => m.id)).toContain(pick!.id)
    expect(isFollowUp(pick!.title)).toBe(false)
  })

  it('a follow-up can\'t replace it, however many follow-ups come after, newest though they are', () => {
    const before = mainHeadline([PAGE, ...MAIN], PAGE.id)
    for (const copies of [1, 5, 20, 40]) {
      const later = Array.from({ length: copies }, (_, i) => r(FOLLOW_UPS[i % FOLLOW_UPS.length]!, { createdAt: `2026-12-13T${String(i % 24).padStart(2, '0')}:30:00.000Z` }))
      const pick = mainHeadline([PAGE, ...MAIN, ...later], PAGE.id)
      expect(pick?.id, `${copies} follow-ups`).toBe(before?.id)
      expect(rankHeadlines([PAGE, ...MAIN, ...later]).every(x => !isFollowUp(x.report.title))).toBe(true)
    }
  })

  // Without its pin the rule can't tell the announcement the page began with from the sale: most reports share its words
  // (Princess Diana, revenge dress, auction), so the page may keep it. That is what the pin is for; the rule's promise
  // is that the buyer's plans, the explainers and the quiz never lead
  it('the revenge dress story without its pin: never the buyer\'s plans, an explainer or the quiz', () => {
    const page = r('Princess Diana’s ‘Revenge Dress’ Returns To Auction After Nearly 30 Years')
    const reports = [
      page,
      r('Princess Diana\'s iconic revenge dress returns to auction'),
      r('Princess Diana’s iconic ‘revenge dress’ sells for record-breaking $5.8 million at auction'),
      r('Diana\'s \'revenge dress\' sells for $5.8 million at New York auction'),
      r('Chile museum revealed as buyer of Diana’s ‘revenge dress’'),
      r('Chilean museum buys Diana’s ‘revenge dress’ for $7.2 million'),
      r('Princess Diana’s dress sells at auction for $7.2 million'),
      r('Who Bought Princess Diana’s ‘Revenge Dress’? What We Know'),
      r('What The Princess Diana ‘Revenge Dress’ Buyer Plans To Do With It'),
      r('Fill in the blank in the quiz: Princess Diana\'s ______ sold for $7.2 million?!'),
    ]
    const pick = mainHeadline(reports, page.id)
    expect(isFollowUp((pick ?? page).title)).toBe(false)
    // and adding the follow-ups changes nothing
    expect(mainHeadline(reports.filter(x => !isFollowUp(x.title)), page.id)?.id).toBe(pick?.id)
  })

  it('keeps the page\'s own headline when it says nearly as much as the best: a good one doesn\'t change wording', () => {
    const page = r('Don McLean, Singer and Writer of ‘American Pie’ and ‘Vincent,’ Dies at 81')
    const reports = [page, r('Don McLean, singer of “American Pie,” dies at 81'), r('American Pie songwriter Don McLean dies at 81'),
      r('Don McLean, "American Pie" singer, dies at age 81'), r('From the archives: Don McLean on writing "American Pie"')]
    const ranked = rankHeadlines(reports)
    const own = ranked.find(x => x.report.id === page.id)!
    expect(own.agreement).toBeGreaterThanOrEqual(KEEP_OWN * ranked[0]!.agreement)
    expect(mainHeadline(reports, page.id)).toBeNull()
  })

  it('in English when two or more reports are; else in the language most are in; nothing agreed on, the page\'s own', () => {
    // one English report among Spanish ones: the Spanish the story is in
    const es = [r('Seis militares murieron en ataque con drones en Colombia', { language: 'es' }),
      r('Ataque con drones deja seis militares muertos en Colombia', { language: 'es' }),
      r('Drone strike kills soldiers', { language: 'en' })]
    expect(mainHeadline(es, es[0]!.id)?.language ?? 'es').toBe('es')
    // no two headlines share a word: none
    expect(mainHeadline([r('Chelsea vs Liverpool: teams, prediction'), r('Rupee records gain against US dollar')], null)).toBeNull()
    // unverified reports never lead; nothing verified, none
    expect(mainHeadline([r('Blasts at plant kill 11', { status: 'pending' }), r('Blasts at plant kill 13', { status: 'pending' })], null)).toBeNull()
  })
})

// Dec 13, 2026 (Devon, 11:56 AM: "How do we add these new features but avoid the downsides"): a story that merged two
// events doesn't lead one's page with the other
describe('sameEvent: never the other event of a merged story', () => {
  it('keeps the Bonteheuwel shooting page its own headline in a story about the Milwaukee mosque shooting', () => {
    const page = r('Two children among 3 killed in Bonteheuwel shooting', { country: 'ZA' })
    const reports = [page, r('US shooting: 2 dead at Milwaukee mosque', { country: 'US' }), r('Two dead in shooting at Milwaukee mosque', { country: 'US' }),
      r('Milwaukee mosque shooting leaves two dead', { country: 'US' })]
    expect(mainHeadline(reports, page.id)).toBeNull()
    // the same page with no country known: too few words in common
    const unknown = reports.map(x => ({ ...x, country: null }))
    expect(mainHeadline(unknown, page.id)).toBeNull()
  })

  it('still moves an announcement to the event, and a page in another language to English, in the same country', () => {
    // (Dec 13's 140-story check: the page said "set to finalize", the reports since say who won)
    const page = r('Louisiana runoffs set to finalize last two House seats of midterms', { country: 'US' })
    expect(sameEvent(page, r('Republicans win last two House seats of midterms following Louisiana runoffs', { country: 'US' }))).toBe(true)
    expect(sameEvent(r('Two children among 3 killed in Bonteheuwel shooting'), r('US shooting: 2 dead at Milwaukee mosque'))).toBe(false)
    expect(sameEvent(r("Brazil's 2027 Women's World Cup raises hopes despite prejudice"), r('Netflix wins US rights for 2030 and 2034 FIFA World Cups'))).toBe(false)
    // across two languages the places must agree (Dec 13's check: two crashes in Bangladesh)
    expect(sameEvent(r('সাতকানিয়ায় ডাম্পার-সিএনজি সংঘর্ষে নিহত ৩', { language: 'bn', country: 'BD', place: 'Satkania' }),
      r('3 killed in truck-motorcycle collision in Jashore', { country: 'BD', place: 'Jashore' }))).toBe(false)
    expect(sameEvent(r('Правительство Бельгии уходит в отставку после провала переговоров о бюджете', { language: 'ru', country: 'BE', place: 'Brussels, Belgium' }),
      r('Belgian prime minister resigns after failed budget negotiations', { country: 'BE', place: 'Brussels' }))).toBe(true)
    // two English match reports that share words but no team (Dec 13's check)
    expect(sameEvent(r('Brighton up to third as they beat Everton to end winless and drawless run'), r('Arsenal Beat Bournemouth To End Winless Run'))).toBe(false)
    expect(sameEvent(r('US House releases bill to extend government funding through January'), r('Trump Signs Funding Bill To Avert US Government Shutdown'))).toBe(true)
    expect(sameEvent(r('Russian nuclear research centre reports serious incident, but no radiation leak'), r('Five staff killed in ‘incident’ at Russian nuclear research centre'))).toBe(true)
    // across two languages with no country filed for the page: only when the places agree (Dec 13's check: Kunigal)
    expect(sameEvent(r('ಕುಣಿಗಲ್ ಬಳಿ ಭೀಕರ ಅಪಘಾತ: ಬಸ್ ಗೆ ಕಾರು ಡಿಕ್ಕಿ', { language: 'kn', place: 'Karnataka' }),
      r('Andhra Pradesh: Five killed as car collides with RTC bus in Anakapalli', { country: 'IN', place: 'Andhra Pradesh' }))).toBe(false)
    expect(sameEvent(r('ಕುಣಿಗಲ್ ಬಳಿ ಭೀಕರ ಅಪಘಾತ', { language: 'kn' }), r('Five killed in bus crash', { country: 'IN' }))).toBe(false)
    // a follow-up page follows the main event, whatever its words
    expect(sameEvent(r('How Donald Trump and Pete Hegseth derailed Fort Hood shooter appeals'), r('U.S. Army executes Fort Hood shooter Nidal Hasan by firing squad'))).toBe(true)
    const ru = r('СМИ: на заводе неподалеку от Белграда прогремели взрывы', { language: 'ru', country: 'RS' })
    expect(mainHeadline([ru, ...MAIN.map(m => ({ ...m, country: 'RS' }))], ru.id)).not.toBeNull()
    // but not to a report filed under another country
    expect(mainHeadline([ru, ...MAIN.map(m => ({ ...m, country: 'ID' }))], ru.id)).toBeNull()
  })
})

// Live, Dec 13, 2026, after the deploy: the Serbia blasts page (placed in Belgrade) kept its Russian headline because the
// best English one was placed in "Serbia", which the place check read as another place
describe('a place that is the country itself agrees with any of its own', () => {
  it('Belgrade and "Serbia", both filed under Serbia: the same event; two Bangladeshi districts still are not', () => {
    expect(isCountry('Serbia', 'RS')).toBe(true)
    expect(isCountry('Belgrade', 'RS')).toBe(false)
    expect(isCountry('United States', 'US')).toBe(true)
    expect(isCountry('Serbia', 'XX')).toBe(false)
    const page = r('СМИ: на заводе неподалеку от Белграда прогремели взрывы', { language: 'ru', country: 'RS', place: 'Belgrade' })
    expect(sameEvent(page, r('Serbia factory explosion death toll rises to 13; blasts linger', { country: 'RS', place: 'Serbia' }))).toBe(true)
    expect(sameEvent(r('সাতকানিয়ায় ডাম্পার-সিএনজি সংঘর্ষে নিহত ৩', { language: 'bn', country: 'BD', place: 'Chittagong' }),
      r('3 killed in truck-motorcycle collision in Jashore', { country: 'BD', place: 'Jashore' }))).toBe(false)
  })
})

describe('the aftermath is a follow-up', () => {
  it('survivors in shock, picking up the pieces, rebuilding after: follow-ups; the blast itself is not', () => {
    expect(isFollowUp('Survivors in shock after Serbian factory blasts')).toBe(true)
    expect(isFollowUp('Residents Left Picking Up The Pieces After Deadly Serbian Explosives Factory Blasts')).toBe(true)
    expect(isFollowUp('Shocked survivors rebuild after blast shatters Serbian suburb')).toBe(true)
    expect(isFollowUp('Town reeling after deadly flood')).toBe(true)
    expect(isFollowUp("Massive blasts rock Serbia's Belgrade in defense factory explosion")).toBe(false)
    expect(isFollowUp('Serbia factory explosion death toll rises to 13; blasts linger')).toBe(false)
  })
  it('on the Serbia story, the blast leads, not the survivors', () => {
    const page = r('СМИ: на заводе неподалеку от Белграда прогремели взрывы', { id: 'page', language: 'ru', country: 'RS', place: 'Belgrade' })
    const reports = [page,
      r('Survivors in shock after Serbian factory blasts', { id: 's1', country: 'RS', place: 'Serbia' }),
      r('Shocked survivors rebuild after blast shatters Serbian suburb', { id: 's2', country: 'RS', place: 'Serbia' }),
      r('Survivors in shock after Serbian factory blasts kill 13', { id: 's3', country: 'RS', place: 'Serbia' }),
      r("Massive blasts rock Serbia's Belgrade in defense factory explosion", { id: 'm', country: 'RS', place: 'Belgrade' }),
      r('Serbia factory explosion death toll rises to 13; blasts linger', { id: 'd', country: 'RS', place: 'Serbia' }),
      r('Deadly blasts at Serbian explosives factory near Belgrade', { id: 'x', country: 'RS', place: 'Serbia' })]
    expect(['m', 'd', 'x']).toContain(mainHeadline(reports, 'page')?.id)
  })
})
