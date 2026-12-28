import CountryDetail from './CountryDetail'
import { fetchCountryStories } from '@/lib/country-stories'
import { crisisFinding, fetchCoverageGap } from '@/lib/coverage-gap'
import { countryLabel } from '@/lib/story-reach'
import { countryFinding, fetchCountryDetail } from '@/lib/country-detail'
import { countryRank, fetchCountryChanges, rankLine } from '@/lib/country-rank'

// A country's page (plan 14, Oct 20, 2026): the server fetches the country's
// top stories, with how many outlets carry each, so they are in the page's
// first HTML; the rest of the page loads in the browser as before
// (CountryDetail.tsx). Its title and description: layout.tsx.

// A crisis country's coverage line comes from the server too (Dec 13, 2026: lib/coverage-gap.ts crisisFinding):
// WorldPulse's outlets for it against UNHCR's people displaced, in words, in the page's first HTML.
// Its numbers come from the server too (Dec 13, 2026, item 7: lib/country-detail.ts): the whole page is in its first
// HTML, with one sentence naming WorldPulse with them; the browser fetches only what is still its own (the
// resilience score). The layout fetches the same address, so the two share one call.
// Where it stands among the countries in the news comes from the server too (Dec 28, 2026: lib/country-rank.ts).
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const [stories, gap, detail, changes] = await Promise.all([fetchCountryStories(code), fetchCoverageGap(), fetchCountryDetail(code), fetchCountryChanges()])
  const coverage = gap && typeof gap === 'object' ? crisisFinding(gap, code) : null
  // where it stands in the world's news, every report counted (Dec 28, 2026: lib/country-rank.ts)
  const standing = countryRank(changes?.countries, code, undefined, changes?.countedAt ?? null)
  const rank = standing ? rankLine(standing) : null
  // Its name for the heading, "What's happening in the United States?" (Dec 13, 2026), said here so it is in the
  // first HTML and the browser draws the same words (lib/story-reach.ts: its own list, then the English region name)
  const place = countryLabel(code)
  const finding = detail ? countryFinding(place ?? detail.name, detail, stories ?? [], code) : null
  // keyed by the country, so moving from one country's page to another's starts afresh
  return <CountryDetail key={code.toUpperCase()} code={code} topStories={stories ?? []} coverage={coverage} rank={rank} place={place} initialDetail={detail} finding={finding} />
}
