import Link from 'next/link'
import { entityPath } from '@/lib/entity-links'
import { dayInterval, isoWeekName, weekSpan, weekStart, weeksBefore } from '@/lib/week'
import { countedAt, recountNote } from '@/lib/recount'
import { ShareMenu } from '@/components/signals/ShareMenu'
import { weekPost } from '@/lib/post-text'
import { compareLine, countryChange, type WeekCompare } from '@/lib/week-compare'
import { jsonLdText, SITE_URL } from '@/lib/page-metadata'
import { API_ORIGIN } from '@/lib/coverage-gap'

// "WorldPulse Week" (plan G11 slice 1, Oct 20, 2026): the week's top stories
// ranked by independent outlets, the busiest countries, and for the week
// under way who is in the news. Server-rendered, so it reads as plain links.

export interface WeekData {
  week: string
  start: string
  end: string
  underWay: boolean
  stories: Array<{ id: string; leadId: string; title: string; place: string | null; category: string | null; severity: string; outletCount: number; verifiedAt?: string | null }>
  /** `before`: the week before's verified stories, over the same span (Dec 1, 2026: Benchmarks) */
  countries: Array<{ code: string; name: string; stories: number; before?: number }>
  people: Array<{ id: string; name: string; reports: number }> | null
  /** The week's verified stories against the week before's (lib/week-compare.ts); absent from weeks kept before Dec 1, 2026 */
  compare?: WeekCompare | null
  generatedAt: string
  /**
   * The week in one sentence, WorldPulse named in it with its address (Dec 13, 2026; Devon, 10:57 AM: "Ok on all of
   * these proceed", item 8; apps/api lib/week-citation.ts weekFinding): absent before the deploy, null with nothing to say
   */
  finding?: string | null
  /** The line to cite the week by, as the API gives it (apps/api lib/week-citation.ts weekCitation) */
  citation?: WeekCitation | null
}

export interface WeekCitation {
  /** WorldPulse, "WorldPulse Week 2026-W50 (so far)" (Dec 7–13, 2026, as of Dec 13, 2026, 15:51 UTC), https://world-pulse.io/week. */
  text: string
  /** The week's page: /week for the week under way, /week/<YYYY>-W<ww> once it is over */
  url: string
  start?: string
  end?: string
}

const weekNumber = (name: string) => Number(name.slice(-2))

/** The page title (" — WorldPulse" is added): dates, which people search for, rather than the week's number */
export function weekTitle(d: Pick<WeekData, 'underWay' | 'start'>): string {
  const span = weekSpan(new Date(d.start))
  return d.underWay ? `This week's top verified stories: ${span}` : `The week's top verified stories: ${span}`
}

/** What the page is, in words: the stories, the countries, and for the week under way who is in the news */
export function weekAbout(d: Pick<WeekData, 'week' | 'underWay' | 'start'>): string {
  const span = weekSpan(new Date(d.start))
  return `The stories the most independent outlets reported ${d.underWay ? 'so far this week' : 'in the week of'} ${span}, the countries with the most verified stories${d.underWay ? ', and who is in the news' : ''}.`
}

/**
 * The page's description (search results, link previews): the week's finding, the sentence AI answers quote, when the
 * API gives one (Dec 13, 2026, as the under-reported pages do); else what the page is
 */
export function weekDescription(d: Pick<WeekData, 'week' | 'underWay' | 'start' | 'finding'>): string {
  return d.finding || weekAbout(d)
}

/** The week's page, as its citation gives it */
export function weekPath(d: Pick<WeekData, 'week' | 'underWay'>): string {
  return d.underWay ? '/week' : `/week/${d.week}`
}

/**
 * Structured data for search engines and dataset search (Dec 13, 2026, item 8): what the week's list is, the finding
 * first, its data's address, and the line to credit it by (creditText), as the page shows it under the finding. The
 * headlines are the outlets' own; WorldPulse's are the counts and the ranking
 */
export function weekJsonLd(d: WeekData): Record<string, unknown> {
  const url = `${SITE_URL}${weekPath(d)}`
  const about = weekAbout(d)
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: `WorldPulse Week ${d.week}${d.underWay ? ' (so far)' : ''}: ${weekTitle(d)}`,
    description: d.finding ? `${d.finding} ${about}` : about,
    url,
    creator: { '@type': 'Organization', name: 'WorldPulse', url: SITE_URL },
    ...(d.citation?.text ? { creditText: d.citation.text } : {}),
    isAccessibleForFree: true,
    // a finished week's days, both included (Dec 28, 2026: lib/week.ts dayInterval); the week under way's up to today
    temporalCoverage: d.underWay ? `${d.start.slice(0, 10)}/${d.generatedAt.slice(0, 10)}` : dayInterval(d.start, d.end),
    ...countedAt(d.generatedAt),
    spatialCoverage: 'World',
    variableMeasured: ['Independent news outlets reporting each story', 'Verified stories per country'],
    distribution: {
      '@type': 'DataDownload',
      encodingFormat: 'application/json',
      contentUrl: `${API_ORIGIN}/api/v1/stories/week${d.underWay ? '' : `?week=${d.week}`}`,
    },
  }
}

/**
 * The line to cite the week by, with how it's counted next to it (Dec 13, 2026, item 8; as the under-reported pages
 * show theirs, Dec 12): the API's own words, so the page, its data and the AI tool cite it alike; its link is a link
 */
function CiteLine({ c }: { c: WeekCitation }) {
  const at = c.text.indexOf(c.url)
  return (
    <p className="mt-4 text-[12px] text-wp-text2 leading-relaxed border border-[rgba(255,255,255,0.08)] rounded-lg px-3 py-2" data-cite>
      <span className="text-wp-text font-semibold">Cite as:</span>{' '}
      {at >= 0
        ? <>{c.text.slice(0, at)}<a href={c.url} className="text-wp-amber underline break-all">{c.url}</a>{c.text.slice(at + c.url.length)}</>
        : c.text}
      {' '}<Link href="/how-we-count" className="text-wp-amber underline whitespace-nowrap">How it&apos;s counted</Link>
    </p>
  )
}

export function WeekView({ data }: { data: WeekData }) {
  const start = new Date(data.start)
  const earlier = weeksBefore(data.week, 4)
  // The week after a finished one: /week when that is the week under way
  const s0 = weekStart(data.week)
  const nextStart = s0 && !data.underWay ? new Date(s0.getTime() + 7 * 86_400_000) : null
  const nextName = nextStart && nextStart.getTime() <= Date.now() ? isoWeekName(nextStart) : null
  const nextHref = nextName ? (nextName === isoWeekName(new Date()) ? '/week' : `/week/${nextName}`) : null
  return (
    <div className="min-h-screen bg-wp-bg text-wp-text">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(weekJsonLd(data)) }} />
      <main className="max-w-3xl mx-auto px-4 py-10">
        <p className="font-mono text-[11px] tracking-widest uppercase text-wp-text3">WorldPulse Week {weekNumber(data.week)} · {weekSpan(start)}{data.underWay ? ' · so far' : ''}</p>
        {/* the week's share picture with its post, in the picture's own words (Nov 29, 2026: lib/post-text.ts) */}
        <div className="mt-2 flex items-start justify-between gap-3">
          <h1 className="text-2xl font-bold text-wp-text">The week&apos;s top verified stories</h1>
          <ShareMenu title={weekTitle(data)} campaign="week" label="Share this week" post={weekPost(data, weekPath(data))} fixed={!data.underWay} />
        </div>
        {/* the week in one sentence, first (Dec 13, 2026, item 8): the sentence AI answers quote, WorldPulse named in it
            with its address, the comparison said rather than left to the reader (apps/api lib/week-citation.ts) */}
        {data.finding && <p className="text-[15px] text-wp-text mt-3 leading-relaxed" data-finding>{data.finding}</p>}
        <p className="text-sm text-wp-text2 mt-2 leading-relaxed">
          Ranked by how many independent outlets reported each story and how serious it is{data.underWay ? ', from Monday until now' : ', Monday to Sunday (UTC)'}.{' '}
          <Link href="/how-we-count" className="text-wp-amber underline">How we count outlets</Link>.
        </p>
        {/* this week against the week before, at a glance (Dec 1, 2026: Benchmarks) */}
        {data.compare && (
          <p className="text-sm text-wp-text mt-3 leading-relaxed" data-week-compare>
            {compareLine(data.compare)}{' '}
            <Link href={`/week/${data.compare.week}`} className="text-wp-amber underline">
              {data.compare.samePoint ? 'See last week' : 'See the week before'}
            </Link>
          </p>
        )}
        {data.citation?.text && <CiteLine c={data.citation} />}
        {/* when a finished week was counted, and why it can change (Dec 28, 2026: lib/recount.ts) */}
        {!data.underWay && recountNote(data.generatedAt) && (
          <p className="mt-2 text-[12px] text-wp-text3 leading-relaxed" data-recounted>{recountNote(data.generatedAt)}</p>
        )}

        {data.stories.length > 0 ? (
          <ol className="mt-6 space-y-4">
            {data.stories.map((s, i) => (
              <li key={s.id} className="flex gap-3">
                <span className="font-mono text-[13px] text-wp-text3 w-6 flex-none text-right">{i + 1}</span>
                <div className="min-w-0">
                  <Link href={`/signals/${s.leadId}`} className="text-[15px] font-semibold text-wp-text hover:text-wp-amber">{s.title}</Link>
                  <p className="text-[12px] text-wp-text3 mt-0.5">
                    {/* the week's own reports only, so a story's page, which counts every report, can show more */}
                    {s.outletCount} outlets {data.underWay ? 'this week' : 'that week'}{s.place ? ` · ${s.place}` : ''}{s.category ? ` · ${s.category}` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-6 text-sm text-wp-text2">No story was reported by two or more outlets this week{data.underWay ? ' yet' : ''}.</p>
        )}

        {data.countries.length > 0 && (
          <section className="mt-10">
            <h2 className="text-base font-semibold text-wp-text">Busiest countries</h2>
            <p className="text-[12px] text-wp-text3 mt-1">
              By verified stories this week{data.compare ? (data.compare.samePoint ? ', against the same point last week' : ', against the week before') : ''}
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {data.countries.map(c => {
                const ch = data.compare ? countryChange(c.stories, c.before, data.compare.samePoint) : null
                return (
                  <li key={c.code}>
                    <Link href={`/countries/${c.code}`} title={ch?.words} className="inline-block rounded-lg border border-[rgba(255,255,255,0.08)] px-3 py-1.5 text-[13px] text-wp-text2 hover:text-wp-text">
                      {c.name} <span className="text-wp-text3">· {c.stories.toLocaleString('en-US')}</span>
                      {ch && <span className="text-wp-text3 font-mono text-[11px]" aria-hidden="true"> {ch.mark}</span>}
                      {ch && <span className="sr-only">: {ch.words}</span>}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {data.people && data.people.length > 0 && (
          <section className="mt-10">
            <h2 className="text-base font-semibold text-wp-text">Who is in the news</h2>
            <p className="text-[12px] text-wp-text3 mt-1">Named in the most reports in the last 7 days</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {data.people.map(p => (
                <li key={p.id}>
                  <Link href={entityPath(p.id, p.name)} className="inline-block rounded-lg border border-[rgba(255,255,255,0.08)] px-3 py-1.5 text-[13px] text-wp-text2 hover:text-wp-text">
                    {p.name} <span className="text-wp-text3">· {p.reports}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <nav aria-label="Other weeks" className="mt-12 text-sm text-wp-text2 flex flex-wrap gap-x-4 gap-y-2">
          {nextHref && <Link href={nextHref} className="text-wp-amber underline">Next week →</Link>}
          {earlier.map(w => (
            <Link key={w} href={`/week/${w}`} className="text-wp-amber underline">Week {weekNumber(w)}</Link>
          ))}
          <Link href="/briefing" className="text-wp-amber underline">Today&apos;s briefing</Link>
          <Link href="/under-reported" className="text-wp-amber underline">Under-reported crises</Link>
        </nav>
      </main>
    </div>
  )
}

