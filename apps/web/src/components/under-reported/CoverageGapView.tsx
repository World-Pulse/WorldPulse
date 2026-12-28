import Link from 'next/link'
import { jsonLdText } from '@/lib/page-metadata'
import { isoWeekName, weekStart, weeksBefore } from '@/lib/week'
import {
  API_ORIGIN, UNHCR_DATA_URL, gapJsonLd, gapPath, gapSpan, gapTitle, outletBases, people, plural,
  type CoverageGapData, type GapCitation, type GapCrisis,
} from '@/lib/coverage-gap'
import { ShareMenu } from '@/components/signals/ShareMenu'
import { gapPost } from '@/lib/post-text'
import { nearTie, tieGap } from '@/lib/near-tie'
import { recountNote } from '@/lib/recount'

// Under-reported crises (the coverage gap, Oct 21, 2026; Devon: "Let's get
// after it"): the countries with at least a million people displaced, ranked
// by how few news outlets reported on them. Server-rendered: plain links.

const weekNumber = (name: string) => Number(name.slice(-2))

function Crisis({ c, week }: { c: GapCrisis; week: boolean }) {
  const lead = c.stories[0]
  const bases = outletBases(c)
  return (
    <li className="flex gap-3">
      <span className="font-mono text-[13px] text-wp-text3 w-6 flex-none text-right pt-0.5">{c.rank}</span>
      <div className="min-w-0 flex-1">
        {/* on a phone the figures go under the name, side by side from sm up; the name's link stays
            inline, as the phone rule giving links 44px (globals.css) would open a gap under a block one */}
        <div className="sm:flex sm:flex-wrap sm:items-baseline sm:gap-x-3">
          <div><Link href={`/countries/${c.code}`} className="text-[16px] font-semibold text-wp-text hover:text-wp-amber">{c.name}</Link></div>
          <div className="mt-0.5 sm:mt-0 text-[13px] text-wp-text2 tabular-nums">
            {people(c.displaced)} displaced · <span className={c.outlets <= 2 ? 'text-wp-amber' : ''}>{plural(c.outlets, 'outlet')}</span>
            {bases && <span className="text-wp-text3"> ({bases})</span>}
            {c.outlets > 0 && <span className="text-wp-text3"> · {people(c.peoplePerOutlet)} people per outlet</span>}
          </div>
        </div>
        {c.outlets === 0 ? (
          <p className="text-[13px] text-wp-text3 mt-1">No outlet WorldPulse reads reported on it {week ? 'that week' : 'in these 7 days'}.</p>
        ) : (
          <>
            {lead && (
              <p className="text-[13px] mt-1 leading-snug">
                <Link href={`/signals/${lead.id}`} className="text-wp-text2 hover:text-wp-amber">{lead.title}</Link>
                <span className="text-wp-text3"> · {lead.verified ? `Verified · ${plural(lead.outlets, 'outlet')}` : plural(lead.outlets, 'outlet')}</span>
              </p>
            )}
            {c.sites.length > 0 && (
              <p className="text-[12px] text-wp-text3 mt-1 break-words">Reported by {c.sites.map(s => s.site).join(', ')}{c.outlets > c.sites.length ? ` and ${c.outlets - c.sites.length} more` : ''}</p>
            )}
          </>
        )}
      </div>
    </li>
  )
}

/**
 * The line to cite the list by, above the rankings, with how it's counted next to it (Dec 12, 2026; an outside review
 * Devon passed on: an AI search assistant read the Week 49 page, linked it and gave its counts right, but didn't name
 * WorldPulse, which the page explained only in its method below the rankings). The API's own words, so the page, the
 * data and the AI tool cite it alike; the report's link is a link.
 */
function CiteLine({ c }: { c: GapCitation }) {
  const at = c.text.indexOf(c.url)
  return (
    <p className="mt-5 text-[12px] text-wp-text2 leading-relaxed border border-[rgba(255,255,255,0.08)] rounded-lg px-3 py-2" data-cite>
      <span className="text-wp-text font-semibold">Cite as:</span>{' '}
      {at >= 0
        ? <>{c.text.slice(0, at)}<a href={c.url} className="text-wp-amber underline break-all">{c.url}</a>{c.text.slice(at + c.url.length)}</>
        : c.text}
      {' '}<a href="#how-its-counted" className="text-wp-amber underline whitespace-nowrap">How it&apos;s counted</a>
    </p>
  )
}

// sourcesRead: how many sources WorldPulse reads today, from the status file like the home page's line (Dec 23, 2026:
// the page said "the 500+ outlets it reads", written in by hand, and AI answers repeated it); null leaves the number out
export function CoverageGapView({ data, sourcesRead = null }: { data: CoverageGapData; sourcesRead?: number | null }) {
  const week = data.window === 'week'
  const share = data.totals.crisisShare * 100
  const tie = nearTie(data.crises)
  // the finished weeks to link: the 4 before this one (or before the week under way)
  const from = week && data.week ? data.week : isoWeekName(new Date())
  const earlier = weeksBefore(from, 4)
  const s0 = week && data.week ? weekStart(data.week) : null
  const nextStart = s0 ? new Date(s0.getTime() + 7 * 86_400_000) : null
  const nextName = nextStart && nextStart.getTime() + 7 * 86_400_000 <= Date.now() ? isoWeekName(nextStart) : null
  return (
    <div className="min-h-screen bg-wp-bg text-wp-text">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(gapJsonLd(data)) }} />
      <main className="max-w-3xl mx-auto px-4 py-10">
        {/* in plain words since Dec 13, 2026 (Dot's advice: keep "coverage gap" for the method, not the label) */}
        <p className="font-mono text-[11px] tracking-widest uppercase text-wp-text3">
          Big crises, little news coverage · {week && data.week ? `Week ${weekNumber(data.week)} · ` : 'Last 7 days · '}{gapSpan(data)}
        </p>
        {/* the list's share picture with its post, in the picture's own words (Nov 29, 2026: lib/post-text.ts) */}
        <div className="mt-2 flex items-start justify-between gap-3">
          <h1 className="text-2xl font-bold text-wp-text">Under-reported crises</h1>
          <ShareMenu title={gapTitle(data)} campaign="under-reported" label="Share this list" post={gapPost(data, gapSpan(data), gapPath(data))} fixed={week} />
        </div>
        {/* the finding in words, first (Dec 13, 2026): the sentence AI answers quote, WorldPulse named in it with its
            address, the comparison said rather than left to the reader (lib/coverage-gap.ts CoverageGapData.finding).
            data-finding: the IndexNow job sends a report once its page shows it (apps/api lib/indexnow-reports.ts) */}
        {data.finding && <p className="text-[15px] text-wp-text mt-3 leading-relaxed" data-finding>{data.finding}</p>}
        <p className="text-sm text-wp-text2 mt-2 leading-relaxed">
          The {data.crises.length} countries where at least a million people have been forced from their homes, ranked by how few
          news outlets reported on them {week ? 'that week' : 'in the last 7 days'}: the most people for the fewest outlets first.
          {data.totals.articles > 0 && (
            <> Together they account for {people(data.totals.crisisDisplaced)} displaced people, and got{' '}
              <strong className="text-wp-text">{share < 10 ? share.toFixed(1) : Math.round(share)}%</strong> of the news articles
              WorldPulse placed in a country {week ? 'that week' : 'this week'}.</>
          )}
        </p>

        {data.citation && <CiteLine c={data.citation} />}
        {/* when a finished week was counted, and why it can change (Dec 28, 2026: lib/recount.ts) */}
        {week && recountNote(data.generatedAt) && (
          <p className="mt-2 text-[12px] text-wp-text3 leading-relaxed" data-recounted>{recountNote(data.generatedAt)}</p>
        )}

        {/* the first two nearly tied: a few outlets either way swap them (Nov 29, 2026: lib/near-tie.ts) */}
        {tie && (
          <p className="mt-6 text-[13px] text-wp-text2 leading-relaxed border-l-2 border-wp-amber pl-3">
            <span className="text-wp-text font-semibold">{tie[0].name} and {tie[1].name} are nearly tied at the top:</span>{' '}
            {Math.round(tie[0].peoplePerOutlet).toLocaleString('en-US')} and {Math.round(tie[1].peoplePerOutlet).toLocaleString('en-US')} displaced
            people per outlet, {tieGap(tie[0], tie[1])} apart. A few outlets either way would swap them.
          </p>
        )}

        <ol className={`${tie ? 'mt-5' : 'mt-8'} space-y-5`}>
          {data.crises.map(c => <Crisis key={c.code} c={c} week={week} />)}
        </ol>

        {data.mostCovered.length > 0 && (
          <section className="mt-10">
            <h2 className="text-base font-semibold text-wp-text">For comparison</h2>
            <p className="text-[12px] text-wp-text3 mt-1">The countries with the most outlets {week ? 'that week' : 'in the last 7 days'}</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {data.mostCovered.map(c => (
                <li key={c.code}>
                  <Link href={`/countries/${c.code}`} className="inline-block rounded-lg border border-[rgba(255,255,255,0.08)] px-3 py-1.5 text-[13px] text-wp-text2 hover:text-wp-text tabular-nums">
                    {c.name} <span className="text-wp-text3">· {plural(c.outlets, 'outlet')}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section id="how-its-counted" className="mt-10 text-[13px] text-wp-text2 leading-relaxed space-y-2 scroll-mt-6">
          <h2 className="text-base font-semibold text-wp-text">How it&apos;s counted</h2>
          <p>
            <span className="text-wp-text">The crises</span> are the countries UNHCR counts at least a million people displaced from,
            inside the country or abroad as refugees and asylum-seekers ({data.unhcrYear} figures,{' '}
            <a href={UNHCR_DATA_URL} className="text-wp-amber underline" rel="noopener noreferrer" target="_blank">UNHCR Refugee Data Finder</a>, CC BY 4.0).
            They are ranked by people displaced per outlet, and any crisis no outlet covered comes first.
          </p>
          <p>
            <span className="text-wp-text">The coverage</span> is the news websites (outlets) WorldPulse placed in each country:
            the sites of the articles in its news reports, from the news sources it reads{sourcesRead ? <> ({sourcesRead.toLocaleString('en-US')} today)</> : null} and the articles GDELT points it to. Data feeds and official press offices don&apos;t count, and neither do reports on sports, culture,
            technology, science or space. {data.totals.outlets > 0 && <>This {week ? 'week' : 'time'}: {plural(data.totals.articles, 'article')} from {plural(data.totals.outlets, 'outlet')} in {plural(data.totals.countries, 'country', 'countries')}.</>}
            {' '}&ldquo;Based there&rdquo; and &ldquo;abroad&rdquo; place the outlets in WorldPulse&apos;s outlet list by their home country, the crisis&apos;s
            own or another; the other websites GDELT points to count as outlets of unknown base, so a crisis&apos;s outlets minus those
            abroad aren&apos;t the ones based there.
          </p>
          <p>
            <span className="text-wp-text">What it can&apos;t tell you:</span> it counts the outlets WorldPulse reads, not all the world&apos;s
            media, and a country&apos;s own outlets count too. UNHCR&apos;s yearly figures don&apos;t include crises newer than them, and
            leave out the Palestine refugees UNRWA serves and people displaced inside Gaza and the West Bank.
          </p>
          <p>
            The same figures as data, free and without a key:{' '}
            <a href={`${API_ORIGIN}/api/v1/coverage-gap${data.week ? `?week=${data.week}` : ''}`} className="text-wp-amber underline break-all">GET /api/v1/coverage-gap{data.week ? `?week=${data.week}` : ''}</a>,
            and for AI assistants the MCP tool under_reported (<Link href="/developers#mcp" className="text-wp-amber underline">how</Link>).
          </p>
        </section>

        <nav aria-label="Other weeks" className="mt-12 text-sm text-wp-text2 flex flex-wrap gap-x-4 gap-y-2">
          {week && <Link href="/under-reported" className="text-wp-amber underline">The last 7 days</Link>}
          {nextName && <Link href={`/under-reported/${nextName}`} className="text-wp-amber underline">Next week →</Link>}
          {earlier.map(w => (
            <Link key={w} href={`/under-reported/${w}`} className="text-wp-amber underline">Week {weekNumber(w)}</Link>
          ))}
          <Link href="/week" className="text-wp-amber underline">WorldPulse Week</Link>
          <Link href="/how-we-count" className="text-wp-amber underline">How we count outlets</Link>
        </nav>
      </main>
    </div>
  )
}
