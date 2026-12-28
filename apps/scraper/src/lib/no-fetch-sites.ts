/**
 * Sites whose own terms keep automated readers out (Dec 24, 2026). The article extractor
 * (pipeline/article-extractor.ts) never requests a page on these domains or any of their subdomains,
 * whatever their robots.txt says: a site that bars bots, scraping, text and data mining or AI use
 * stays out, and nothing works around that. Only sites whose own terms bar bots, scraping, text
 * and data mining or AI use are here: sites left out of the feeds for other reasons (no dates,
 * reposting, paywalls, a refused request) are not, and robots.txt is read live for every site
 * (lib/site-rules.ts). Seeded from the source reviews' notes (sources/__tests__) and the sites kept
 * as sources on Devon's calls despite such terms.
 */
export const NO_FETCH_SITES: ReadonlyArray<readonly [domain: string, why: string]> = [
  ['actualno.com', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['aftonbladet.se', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
  ['apa.az', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
  ['baseeratonline.com', 'terms bar robots, spiders, crawling or scraping (feed review, Dec 6)'],
  ['bbc.co.uk', 'as bbc.com'],
  ['bbc.com', 'business use of its feeds and computer or AI analysis need permission; robots and scripts barred'],
  ['bbci.co.uk', 'the BBC\'s feed address: as bbc.com'],
  ['bloomberg.com', 'terms bar any scraper, robot, bot, spider or data mining without written consent'],
  ['businessinsider.com.pl', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['cgtn.com', 'terms ban robots and data mining'],
  ['chandrikadaily.com', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
  ['delfi.lt', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['dhauru.com', 'terms bar automated collection (feed review, Dec 7)'],
  ['dn.se', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
  ['dunyanews.tv', 'terms bar bots, scraping or automated collection (feed review, Dec 7)'],
  ['economic.bg', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['ekantipur.com', 'Kantipur Publications\' terms bar reaching its sites by bot or script (feed review, Dec 7)'],
  ['ettoday.net', 'rsl.xml asks payment for any AI use (a text and data mining reservation)'],
  ['expressen.se', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
  ['fakt.pl', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['france24.com', 'France Médias Monde reserves text and data mining and bars automated copying'],
  ['freemalaysiatoday.com', 'terms forbid automated reading (feed review, Oct 20)'],
  ['gaonconnection.com', 'terms bar robots, spiders, crawling or scraping (feed review, Dec 6)'],
  ['haaretz.co.il', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['hani.co.kr', 'terms bar AI training or crawling (feed review, Nov 19)'],
  ['idntimes.com', 'terms bar automated collection, scraping and AI training (feed review, Dec 6)'],
  ['indiatoday.in', 'terms bar robots (feed review, Dec 6)'],
  ['isolezwe.co.za', 'Independent Media\'s terms bar harvesting by search technology for commercial gain (feed review, Nov 19)'],
  ['isolezwelesixhosa.co.za', 'Independent Media\'s terms bar harvesting for commercial gain'],
  ['jamuna.tv', 'terms bar bots, scraping or automated collection (feed review, Dec 7)'],
  ['jdn.co.il', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['jpost.com', 'terms bar collection by any automated means'],
  ['kathmandupost.com', 'Kantipur Publications\' terms bar reaching its sites by bot or script (feed review, Dec 7)'],
  ['kuenselonline.com', 'held back on its terms (feed review, Oct 31)'],
  ['mirrormedia.mg', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['nbcsvg.com', 'held back on its terms (feed review, Oct 31)'],
  ['nepalitimes.com', 'terms bar bots, scraping or automated collection (feed review, Dec 7)'],
  ['newsweek.pl', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['nknews.org', 'terms bar automated reading (feed review, Nov 11 and Dec 4)'],
  ['ntv.co.jp', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['nyasatimes.com', 'terms forbid robots and scraping (feed review, Oct 20)'],
  ['onet.pl', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['qaumitanzeem.com', 'terms bar robots, spiders, crawling or scraping (feed review, Dec 6)'],
  ['rfi.fr', 'France Médias Monde reserves text and data mining and bars automated copying'],
  ['roznamasahara.com', 'terms bar robots, spiders, crawling or scraping (feed review, Dec 6)'],
  ['scmp.com', 'terms bar crawlers, scrapers, text and data mining and AI use'],
  ['sspai.com', 'terms or robots.txt bar crawlers (feed review, Dec 6)'],
  ['storm.mg', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
  ['svd.se', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
  ['svt.se', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
  ['sydsvenskan.se', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
  ['theguardian.com', 'terms bar scraping, robots and machine-learning or AI use'],
  ['themarker.com', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['thenational.com.pg', 'terms bar bots and scrapers (feed review, Dec 12)'],
  ['timesnowhindi.com', 'terms bar automated systems, scraping and AI (feed review, Dec 6)'],
  ['timesofindia.indiatimes.com', 'terms bar scraping and aggregation'],
  ['tribune.com.pk', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
  ['tv9gujarati.com', 'terms bar automated systems, scraping and AI (feed review, Dec 6)'],
  ['tv9hindi.com', 'terms bar automated systems, scraping and AI (feed review, Dec 6)'],
  ['vrt.be', 'terms bar bots, scripts, scrapers and AI and reserve text and data mining (feed review, Dec 7)'],
  ['vz.lt', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['weefmgrenada.com', 'terms bar automated reading (feed review, Nov 11)'],
  ['wiadomosci.wp.pl', 'terms ban robots, scraping, data mining or AI training (feed review, Nov 21)'],
  ['yomiuri.co.jp', 'terms bar robots, scraping, data mining or AI training (feed review, Nov 19)'],
]

const DOMAINS = new Set(NO_FETCH_SITES.map(([d]) => d))

/** The listed domain a host falls under (the host itself or a parent domain), or null */
export function noFetchDomain(host: string): string | null {
  let h = host.toLowerCase().replace(/\.$/, '')
  if (h.startsWith('www.')) h = h.slice(4)
  for (;;) {
    if (DOMAINS.has(h)) return h
    const dot = h.indexOf('.')
    if (dot < 0) return null
    h = h.slice(dot + 1)
  }
}
