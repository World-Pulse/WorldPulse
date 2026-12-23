import Link from 'next/link'
import { countryLabel } from '@/lib/story-reach'
import { NAMES_PER_COUNTRY, utcLabel, type StoryCoverage as Coverage } from '@/lib/story-coverage'

/**
 * Who covered it where (Dec 17, 2026; Devon's item 2): who reported the story first and when, its outlets of the last
 * two days by the country they are based in, and their languages. A server component: in the page as sent.
 */
export function StoryCoverage({ coverage }: { coverage: Coverage }) {
  const { first, countries, moreCountries, unplaced, languages } = coverage
  const firstWhere = first?.country ? countryLabel(first.country, true) : null
  return (
    <section aria-labelledby="coverage-heading" className="mx-auto max-w-5xl px-4 pb-6">
      <div className="p-4 rounded-xl border border-white/10 bg-white/[0.02] space-y-2 text-[13px] text-wp-text2 leading-relaxed">
        <h2 id="coverage-heading" className="font-mono text-[11px] tracking-widest uppercase text-wp-text2">Who covered it where</h2>
        {first && (
          <p>
            First reported by <strong className="text-wp-text font-medium">{first.name}</strong>
            {firstWhere ? ` (${firstWhere})` : ''}, {utcLabel(first.at)}.
          </p>
        )}
        {countries.length > 0 && (
          <p>
            Its outlets of the last two days, by the country they are based in:{' '}
            {countries.map((c, i) => (
              <span key={c.code}>
                {i > 0 && '; '}
                <Link href={`/countries/${c.code}`} className="text-wp-text hover:text-wp-amber">{c.label}</Link>
                {c.own && <span className="text-wp-text3"> (where it happened)</span>}
                {' '}{c.outlets.length} ({c.outlets.slice(0, NAMES_PER_COUNTRY).join(', ')}{c.outlets.length > NAMES_PER_COUNTRY ? `, ${c.outlets.length - NAMES_PER_COUNTRY} more` : ''})
              </span>
            ))}
            {moreCountries > 0 && <span>; and {moreCountries} more {moreCountries === 1 ? 'country' : 'countries'}</span>}
            {unplaced > 0 && <span className="text-wp-text3">; {unplaced} {unplaced === 1 ? 'outlet' : 'outlets'} not placed</span>}.
          </p>
        )}
        {languages.length > 0 && (
          <p>
            {languages.length === 1 ? `Reported in ${languages[0]} only.` : `Reported in ${languages.length} languages: ${languages.join(', ')}.`}
          </p>
        )}
      </div>
    </section>
  )
}
