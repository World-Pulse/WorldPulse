import type { Metadata } from 'next'
import Link from 'next/link'
import { pageMetadata, jsonLdText, SITE_URL } from '@/lib/page-metadata'
import { fetchHomeTotals } from '@/lib/home-totals'

// Plan G19 (Oct 20, 2026): what "N outlets" and "Verified" mean, in words a
// reader can check against the code (scraper pipeline/correlate.ts counts a
// story's outlets; GET /api/v1/stories counts the websites in its links)
export const metadata: Metadata = pageMetadata({
  path: '/how-we-count',
  title: 'How we count independent outlets',
  description: 'What “Verified · N outlets · N countries” and “unconfirmed” mean on WorldPulse: how a story gets its outlet count, where the outlets are from, what is not counted twice, and what the count cannot tell you.',
})

const STEPS: Array<{ id?: string; h: string; p: React.ReactNode }> = [
  {
    h: 'An outlet is a website',
    p: 'Every report keeps the link to the original article. The outlets of a story are the different websites in those links (a leading “www.” is ignored). Twelve articles on one website are one outlet.',
  },
  {
    h: 'The same story is grouped first',
    p: 'Reports of one event are grouped into one story by their headline wording, place and time. The count belongs to the story, not to a single report, so “Verified · 12 outlets” means twelve websites carried that story.',
  },
  {
    h: 'The count covers the story’s last two days',
    p: 'A story can run for days, and related reports keep joining it. So the number shown with a story counts the websites that reported it in the two days up to its latest report. A story that has run longer also shows how many have reported it since it began, as in “48 outlets in its last 2 days · 143 since Oct 10”. A week’s page counts that week’s reports.',
  },
  {
    // Dec 7, 2026: the count's name and how to cite it (apps/api/src/lib/story-citation.ts, story-count-history.ts)
    id: 'worldpulse-count',
    h: 'The WorldPulse Count, and how to cite it',
    p: 'That number is the WorldPulse Count: the outlets (websites) that reported a story in the two days up to its latest report. It changes as reports come in, so every story page gives it with the time it was counted, in a line ready to quote: “WorldPulse Count: 81 outlets in 36 countries (verified), as of Dec 8, 2026, 03:13 UTC. Source: WorldPulse” and the story’s link. Under that line, the story’s count history lists every count it has had and from when, so a number quoted earlier can be checked against the time it was quoted. The API gives the same line with every story (its citation), and each story’s history at /api/v1/stories/<id>/count-history. WorldPulse’s terms ask for a link back to world-pulse.io when you use its counts.',
  },
  {
    h: 'What is not counted twice',
    // Said as the count works (Dec 13, 2026): the WorldPulse Count counts every website in a story's links (GET
    // /api/v1/stories), a site that ran a copy included; copies count once only toward "verified" (the scraper's
    // source_count, pipeline/independence.ts). This said a second website that copied the article wasn't counted twice.
    p: 'A second report from a website the story already has: each website counts once, however many articles it runs on the story. Copies of one article on other websites (the same article slug, or the same headline word for word) count as one source toward “verified”, since they are not independent reporting; in the outlet count, each website that ran a copy still counts: it carried the story.',
  },
  {
    // plan 15 (Oct 22, 2026): the outlet directory, apps/api/src/lib/outlet-directory.ts
    id: 'kinds',
    h: 'What kind of outlet it is',
    p: 'Each outlet in WorldPulse’s list of sources has a kind: a news agency (a wire service such as Reuters, AP or Yonhap, whose copy other outlets often run), international (a broadcaster or publisher for the world or a whole region, such as the BBC or Al Jazeera), national, local, specialist (one subject, such as business, defence, science or shipping), aggregator (mostly other outlets’ reports) or official source (a government, central bank, court, the UN or the Red Cross). Outlets a government runs are marked state media. A story page shows each outlet’s kind, and the API gives it as site_info. Every kind counts the same toward Verified; the kind helps you judge who is saying it. Websites outside the list, such as many of the articles GDELT points to, have no kind yet.',
  },
  {
    // Nov 8, 2026: apps/api/src/lib/outlets.ts outletReach, from the same outlet directory
    id: 'reach',
    h: 'Where the outlets are from',
    p: 'Each outlet in the list of sources also has a home country. A story says how many countries its outlets are from (“Verified · 81 outlets · 36 countries”) and how many of them are newsrooms of the country the story is in (“2 from Poland”): the outlets closest to what happened. The story’s country is the one most of its reports are pinned to on the map. Websites outside the list have no country yet, so a story’s outlets are from at least that many countries. A story that only outlets abroad carry, or only the country’s own, is worth reading with that in mind; the count of countries says nothing about whether those outlets agree.',
  },
  {
    // plan 11a (Oct 22, 2026): the second read lowers (the scraper's pipeline/second-read.ts); "not an event" too since Oct 30, roundups aside
    id: 'severity',
    h: 'How serious it is',
    p: 'Each report is rated low, medium, high or critical from its own words: how many died or were hurt, and what kind of event it is. Critical is 100 or more dead, a nuclear or chemical attack or a major disaster happening now; high is 5 or more dead or 100 or more injured, a bombing, a coup or a major storm; medium is any death, fighting, protests, arrests or a change of policy. A report only one outlet carries is medium at most, except disasters, health and security. A high or critical report that fewer than three outlets carry gets a second read by an AI model. When the second read rates it lower, the report goes down one level, and its page says so (“Lowered from high by a second read”). Once three or more outlets carry the story, its words decide again. When the second read finds analysis or a feature rather than a new event, the report goes down one level the same way; a roundup only gets the note, because a digest can lead with news no other report carries.',
  },
  {
    id: 'score',
    h: 'The reliability score',
    p: 'Every report gets a score from 0 to 100%. It starts from the outlet’s rating in WorldPulse’s list of sources (most outlets are rated between 70% and 90%, state-run outlets between 45% and 60%), moved a few points by the report itself, for example: a summary and a place add a little; a state-run outlet on conflict, politics, elections or security loses 10 points; and a single report marked high or critical loses up to 15. The same report always gets the same score. Each further independent outlet that reports the story closes 40% of the gap to 98%: a report at 80% goes to 87% with a second outlet and to 92% with a third. No story reaches 100%. AI checks and reader flags don’t change the score; an AI check can send a story back to pending when its outlets describe different events.',
  },
  {
    h: 'When a story becomes Verified',
    p: 'When two or more outlets report it and its reliability score reaches 65%. An AI check then reads the reports and looks for contradictions on facts such as where, who and how many.',
  },
  {
    // plan N2 (Oct 23, 2026): scraper pipeline/second-outlet.ts and independence.ts. Dec 24, 2026 (Devon, 8:27 AM: "Yes"):
    // "a few hundred news feeds" became the 2,000+ news sources it reads, as the developer page says (2,264 on Dec 23)
    id: 'second-outlet',
    h: 'A second outlet from GDELT',
    p: 'WorldPulse reads 2,000+ news sources, but the world has many more newsrooms, so many reports start with one outlet even when others carried the story. Every 15 minutes it also reads GDELT’s free list of the articles news outlets published, and looks for another outlet for each English report of medium or higher seriousness that has only one. An article counts only when it is on a different website, from a newsroom (not an aggregator, a press-release wire or a content farm), has a headline that matches the report’s story, and is not a copy: sister sites of one owner that run the same article, and one wire story on many papers, count as one outlet. Up to three such outlets are added to a report, with links, and its page says “Also reported by”.',
  },
  {
    // plan D6 (Oct 15, 2026): scraper pipeline/crosscheck.ts
    id: 'cross-check',
    h: 'The cross-check read, and held stories',
    p: 'When a report turns verified because another outlet joined it, an AI model reads the outlets’ reports and says whether they describe the same event and whether they agree on its main facts. If they describe different events, the report goes back to pending (held), and its page says so. If the outlets describe the same event but differ on facts, the page says “the outlets differ”. When the AI gives no answer, nothing is held and the story stays verified. A held story can verify again when further outlets report it.',
  },
]

const LIMITS = [
  'Verified means “more than one outlet says so”, not “proven true”. Outlets can repeat the same mistaken source.',
  'Websites, not owners, are counted: two sites of one publisher count as two, and so do two sites that ran the same wire article.',
  'Grouping goes by wording, so now and then two cards describe one event, or two events are grouped.',
]

/**
 * Unconfirmed and verified as defined terms, beside the count (Dec 25, 2026; the section #unconfirmed): asked how to treat
 * a story only one outlet carries, four AI engines explained WorldPulse's rule only when given its link
 */
const STATUS_TERMS = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'DefinedTerm',
      name: 'Unconfirmed (WorldPulse)',
      description: 'A story only one outlet has reported so far, or whose reliability score is still under 65%. It says nothing against the story: one outlet may be first, or have it alone.',
      url: `${SITE_URL}/how-we-count#unconfirmed`,
      inDefinedTermSet: { '@type': 'DefinedTermSet', name: 'How WorldPulse counts', url: `${SITE_URL}/how-we-count` },
    },
    {
      '@type': 'DefinedTerm',
      name: 'Verified (WorldPulse)',
      description: 'A story two or more outlets report, with a reliability score of 65% or more. It means more than one outlet says so, not that it is proven true.',
      url: `${SITE_URL}/how-we-count#unconfirmed`,
      inDefinedTermSet: { '@type': 'DefinedTermSet', name: 'How WorldPulse counts', url: `${SITE_URL}/how-we-count` },
    },
  ],
}

/** The WorldPulse Count as a defined term, for search engines and AI assistants asked what it is (Dec 7, 2026) */
const COUNT_TERM = {
  '@context': 'https://schema.org',
  '@type': 'DefinedTerm',
  name: 'WorldPulse Count',
  description: 'The number of outlets (websites) that reported a story in the two days up to its latest report, as WorldPulse counts them: each website once, however many articles it runs. Given with the time it was counted, and with the story\u2019s count history.',
  url: `${SITE_URL}/how-we-count#worldpulse-count`,
  inDefinedTermSet: { '@type': 'DefinedTermSet', name: 'How WorldPulse counts', url: `${SITE_URL}/how-we-count` },
}

export default async function HowWeCountPage() {
  // Plan N2: today's totals, from the same status file as the home page's line
  const totals = await fetchHomeTotals()
  return (
    <div className="min-h-screen bg-wp-bg text-wp-text">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(COUNT_TERM) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(STATUS_TERMS) }} />
      <main className="max-w-2xl mx-auto px-4 py-10">
        <h1 className="text-2xl font-bold text-wp-text">How we count independent outlets</h1>
        <p className="text-sm text-wp-text2 mt-2 mb-8 leading-relaxed">
          Every story on WorldPulse shows how many outlets reported it. This page says exactly what that number is, so you can decide how much to trust it.
        </p>
        {(totals.verified24h || totals.sources) && (
          <p className="text-sm text-wp-text mb-8 leading-relaxed rounded border border-[rgba(255,255,255,0.07)] px-4 py-3">
            <span className="font-semibold">Today:</span>{' '}
            {totals.verified24h && <><span className="text-wp-cyan">{totals.verified24h.toLocaleString('en-US')} stories</span> reached Verified in the last 24 hours</>}
            {totals.verified24h && totals.sources && ', '}
            {totals.sources && <>{totals.verified24h ? 'from' : 'reading'} {totals.sources.toLocaleString('en-US')} sources the scraper reads</>}
            .
          </p>
        )}
        {/* Dec 25, 2026 (Dot's AI-answer checks of Dec 24 in the shared Notion queue; Devon, 2:11 AM ET: "Yes" to building it
            for his review): asked how to treat a story only one outlet carries, none of four AI engines named WorldPulse,
            and all four explained its rule once given the link. The answer first, with an example; the numbers are the
            steps' own (the score, step 7; Verified, step 8; GDELT, step 9) */}
        <section id="unconfirmed" aria-labelledby="unconfirmed-title" className="mb-10 rounded border border-[rgba(255,255,255,0.07)] px-4 py-4 scroll-mt-24">
          <h2 id="unconfirmed-title" className="text-base font-semibold text-wp-text">Unconfirmed is not false, and verified is not proven</h2>
          <dl className="mt-3 space-y-3 text-sm text-wp-text2 leading-relaxed">
            <div>
              <dt className="font-semibold text-wp-text">Unconfirmed</dt>
              <dd>Only one outlet has reported the story so far, or its reliability score is still under 65%. That says nothing against it: one outlet may simply be first, or have the story alone. WorldPulse keeps looking for another outlet in the sources it reads and, for English reports of medium seriousness or higher, every 15 minutes in GDELT’s list of articles.</dd>
            </div>
            <div>
              <dt className="font-semibold text-wp-text">Verified</dt>
              <dd>Two or more outlets report it and its reliability score reaches 65%. It means more than one outlet says so, not that it is proven true: outlets can repeat the same mistaken source. Copies of one article on other websites count as one source toward it.</dd>
            </div>
            <div>
              <dt className="font-semibold text-wp-text">An example</dt>
              <dd>A report from one outlet rated 80% is unconfirmed. Once another outlet reports the same event in an article of its own, the score rises to 87% and the story is verified. Had that website only run a copy of the first article, it would add to the outlet count, but the story would stay unconfirmed. A report that starts lower needs more: one at 40% reaches 63% with a second outlet, still under 65%, and 77% with a third.</dd>
            </div>
            <div>
              <dt className="font-semibold text-wp-text">Where to see it</dt>
              <dd>Every story page shows its status, its outlets and its score. WorldPulse’s <Link href="/developers#mcp" className="text-wp-amber underline">free AI tools</Link> list the serious reports only one outlet has carried so far (unconfirmed: leads, not facts) and the reports that just found their second outlet (newly_verified). Story pages are offered to search engines once a story is verified, so a search may not find one that only one outlet has carried; its page stays open to anyone with the link.</dd>
            </div>
          </dl>
        </section>
        <ol className="space-y-6">
          {STEPS.map((s, i) => (
            <li key={s.h} id={s.id}>
              <h2 className="text-base font-semibold text-wp-text">{i + 1}. {s.h}</h2>
              <p className="text-sm text-wp-text2 mt-1 leading-relaxed">{s.p}</p>
            </li>
          ))}
        </ol>
        <h2 className="text-base font-semibold text-wp-text mt-10">What the count cannot tell you</h2>
        <ul className="list-disc pl-5 mt-2 space-y-2 text-sm text-wp-text2 leading-relaxed">
          {LIMITS.map(l => <li key={l}>{l}</li>)}
        </ul>
        <p className="text-sm text-wp-text2 mt-8 leading-relaxed">
          Got a link someone shared? <Link href="/check" className="text-wp-amber underline">Check how many outlets reported it</Link>.
        </p>
        <p className="text-sm text-wp-text2 mt-3 leading-relaxed">
          See today’s <Link href="/briefing" className="text-wp-amber underline">verified stories</Link>, the{' '}
          <Link href="/map" className="text-wp-amber underline">live map</Link>, or the <Link href="/help" className="text-wp-amber underline">Help &amp; FAQ</Link>.
        </p>
      </main>
    </div>
  )
}
