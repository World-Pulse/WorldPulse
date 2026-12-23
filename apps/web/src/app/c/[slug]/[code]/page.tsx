import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { SITE_NAME, SITE_URL, jsonLdText, metaDescription } from '@/lib/page-metadata'
import { countryLabel } from '@/lib/story-reach'
import {
  SITUATION_HOURS, SITUATION_LABELS, SITUATION_TOPICS, STANDING_DAYS, fetchSituationStories, fetchTopicCountries,
  isSituationTopic, situationJsonUrl, situationPath, standingOf, type SituationStory, type SituationTopic,
} from '@/lib/situation-page'

/**
 * world-pulse.io/c/<topic>/<country>, e.g. /c/security/NG, "Security in Nigeria" (Dec 17, 2026; Devon, Dec 16:
 * "Let's go for all 6", item 3): one stable page per ongoing situation, for the four topics the AI bots read the most of
 * against what WorldPulse publishes (security, disasters, conflict, elections; Dec 16's map: 2.45, 2.32, 1.74 and 1.6
 * times their share). Its biggest stories of the last 3 days with each one's WorldPulse Count, and where the country
 * stands among the topic's countries this week. Built on the server; its data is linked from the head as JSON.
 */

class SituationUnavailableError extends Error {
  constructor() {
    super('The situation could not be loaded: the API did not answer')
    this.name = 'SituationUnavailableError'
  }
}

interface Situation {
  topic: SituationTopic
  code: string
  place: string
  stories: SituationStory[]
  standing: { reports: number; rank: number; of: number } | null
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

function ago(iso: string | null, now: number): string {
  if (!iso) return ''
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000))
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`
}

async function situationOrStop(slug: string, rawCode: string): Promise<Situation> {
  if (!isSituationTopic(slug) || !/^[A-Za-z]{2}$/.test(rawCode)) notFound()
  const code = rawCode.toUpperCase()
  const place = countryLabel(code, true)
  if (!place) notFound()
  const [stories, countries] = await Promise.all([fetchSituationStories(slug, code), fetchTopicCountries(slug)])
  if (stories === 'unavailable') throw new SituationUnavailableError()
  return { topic: slug, code, place, stories, standing: standingOf(countries, code) }
}

/** "Security in Nigeria", "Elections in the United States" */
const headingOf = (s: Situation) => `${SITUATION_LABELS[s.topic]} in ${s.place}`

/** The page's summary, also its description */
function summaryOf(s: Situation): string {
  const topic = SITUATION_LABELS[s.topic].toLowerCase()
  const week = s.standing
    ? `WorldPulse counted ${plural(s.standing.reports, 'report')} about ${topic} in ${s.place} in the last ${STANDING_DAYS} days, ${s.standing.rank === 1 ? 'the most' : `the ${ordinal(s.standing.rank)} most`} of any country.`
    : `WorldPulse counted no reports about ${topic} in ${s.place} among the most-reported countries of the last ${STANDING_DAYS} days.`
  const lead = s.stories[0]
  return lead
    ? `${week} ${plural(s.stories.length, 'story', 'stories')} in the last ${SITUATION_HOURS / 24} days; the biggest, "${lead.title}", was reported by ${plural(lead.outletCount, 'outlet')}${lead.countries > 1 ? ` in ${lead.countries} countries` : ''}.`
    : `${week} No story about ${topic} in ${s.place} in the last ${SITUATION_HOURS / 24} days.`
}

/** "2nd", "11th", "23rd" */
function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string; code: string }> }): Promise<Metadata> {
  const { slug, code } = await params
  const s = await situationOrStop(slug, code)
  const path = situationPath(s.topic, s.code)
  const title = `${headingOf(s)}: the latest stories`
  const description = metaDescription(summaryOf(s))
  return {
    title: `${title} — ${SITE_NAME}`,
    description,
    alternates: { canonical: path, types: { 'application/json': [{ url: situationJsonUrl(s.topic, s.code), title: `${headingOf(s)}, as JSON` }] } },
    openGraph: { title, description, type: 'website', url: path, siteName: SITE_NAME },
    twitter: { card: 'summary', title, description },
    ...(s.stories.length > 0 ? {} : { robots: { index: false, follow: true } }),
  }
}

export default async function SituationPage({ params }: { params: Promise<{ slug: string; code: string }> }) {
  const { slug, code } = await params
  const s = await situationOrStop(slug, code)
  const now = Date.now()
  const path = situationPath(s.topic, s.code)
  const others = SITUATION_TOPICS.filter(t => t !== s.topic)

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${headingOf(s)}: the latest stories`,
    url: `${SITE_URL}${path}`,
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: SITE_URL },
    about: [{ '@type': 'Thing', name: SITUATION_LABELS[s.topic] }, { '@type': 'Country', name: countryLabel(s.code, false) ?? s.code }],
    ...(s.stories.length > 0 ? {
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: s.stories.slice(0, 10).map((st, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE_URL}/signals/${st.leadId}`, name: st.title })),
      },
    } : {}),
  }

  return (
    <main className="min-h-screen bg-wp-bg text-wp-text">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jsonLd) }} />
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-8">
        <nav className="flex items-center gap-2 font-mono text-[11px] text-wp-text3 min-w-0" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-wp-text transition-colors flex-shrink-0">Home</Link>
          <span>/</span>
          <Link href={`/c/${s.topic}`} className="hover:text-wp-text transition-colors flex-shrink-0">{SITUATION_LABELS[s.topic]}</Link>
          <span>/</span>
          <span className="text-wp-text2 truncate">{countryLabel(s.code, false)}</span>
        </nav>

        <header className="space-y-2">
          <h1 className="text-[26px] sm:text-[32px] font-bold leading-tight [text-wrap:balance]">{headingOf(s)}</h1>
          <p className="text-[15px] text-wp-text2 leading-relaxed">{summaryOf(s)}</p>
        </header>

        <section aria-labelledby="stories-heading" className="space-y-3">
          <h2 id="stories-heading" className="font-mono text-[10px] tracking-widest uppercase text-wp-text3">
            The biggest stories · last {SITUATION_HOURS / 24} days
          </h2>
          {s.stories.length === 0 ? (
            <p className="text-[13px] text-wp-text3">No story in these days. <Link href={`/countries/${s.code}`} className="text-wp-text2 hover:text-wp-amber">All the news about {s.place}</Link>.</p>
          ) : (
            <ol className="space-y-2">
              {s.stories.map(st => (
                <li key={st.id}>
                  <Link href={`/signals/${st.leadId}`} className="block p-3 rounded-xl border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05] transition-colors group">
                    <div className="flex items-center gap-2 mb-1 font-mono text-[10px] text-wp-text3 flex-wrap">
                      <span>WorldPulse Count: {plural(st.outletCount, 'outlet')}{st.countries > 1 ? ` in ${st.countries} countries` : ''}</span>
                      {st.verifiedAt && <span className="text-wp-green">✓ verified</span>}
                      {st.place && <span>· {st.place}</span>}
                      {st.updatedAt && <span>· {ago(st.updatedAt, now)}</span>}
                    </div>
                    <p className="text-[14px] text-wp-text group-hover:text-white leading-snug">{st.title}</p>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="more-heading" className="space-y-2 text-[13px] text-wp-text3">
          <h2 id="more-heading" className="font-mono text-[10px] tracking-widest uppercase">More</h2>
          <p>
            <Link href={`/countries/${s.code}`} className="text-wp-text2 hover:text-wp-amber">All the news about {s.place}</Link>
            {' · '}
            <Link href={`/c/${s.topic}`} className="text-wp-text2 hover:text-wp-amber">{SITUATION_LABELS[s.topic]} worldwide</Link>
          </p>
          <p>
            In {s.place}:{' '}
            {others.map((t, i) => (
              <span key={t}>{i > 0 && ' · '}<Link href={situationPath(t, s.code)} className="text-wp-text2 hover:text-wp-amber">{SITUATION_LABELS[t]}</Link></span>
            ))}
          </p>
          <p>
            Each story&apos;s WorldPulse Count is the number of outlets that reported it in its last two days (<Link href="/how-we-count" className="text-wp-text2 hover:text-wp-amber">how WorldPulse counts</Link>).
            The same data as JSON: <a href={situationJsonUrl(s.topic, s.code)} className="text-wp-text2 hover:text-wp-amber break-all">{situationJsonUrl(s.topic, s.code)}</a>
          </p>
        </section>
      </div>
    </main>
  )
}
