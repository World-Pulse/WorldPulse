import type { Metadata } from 'next'
import Link from 'next/link'
import { pageMetadata, SITE_URL, jsonLdText } from '@/lib/page-metadata'
import { COUNTRIES_COVERED } from '@/lib/coverage-count'
import { NAME_LINE, organizationJsonLd } from '@/lib/site-name'
import { X_HANDLE } from '@/lib/share-links'

// The About page (Dec 7, 2026, Devon: "Lock in the name ... Add a line to the About page"): there was none (a
// guessed /about led to How we count), so what WorldPulse is, its one name and address, and how to reach it
export const metadata: Metadata = pageMetadata({
  path: '/about',
  title: 'About',
  description: 'What WorldPulse is: world news with how many independent newsrooms reported each story, and which ones. One word, one address: world-pulse.io.',
})

const WHAT_IT_IS = 'WorldPulse shows how many independent newsrooms reported each world story, and which ones.'

const ABOUT_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'AboutPage',
  name: 'About WorldPulse',
  url: `${SITE_URL}/about`,
  mainEntity: organizationJsonLd(WHAT_IT_IS),
}

const link = 'text-wp-amber underline'

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-wp-bg text-wp-text">
      <script
        type="application/ld+json"
        // Fixed data from this file; "<" escaped so nothing can close the tag
        dangerouslySetInnerHTML={{ __html: jsonLdText(ABOUT_JSON_LD) }}
      />
      <main className="max-w-2xl mx-auto px-4 py-10">
        <h1 className="text-2xl font-bold text-wp-text">About WorldPulse</h1>
        <p className="text-sm text-wp-text2 mt-2 leading-relaxed">
          {WHAT_IT_IS} Don’t trust one headline: count the newsrooms.
        </p>

        <h2 className="text-base font-semibold text-wp-text mt-8">What it does</h2>
        <p className="text-sm text-wp-text2 mt-1 leading-relaxed">
          WorldPulse reads the news from outlets, wire services and government and institutional feeds in{' '}
          {COUNTRIES_COVERED} countries. It groups the reports of each event into one story and counts the websites that
          carried it. A story is Verified when two or more outlets report it and its reliability score reaches 65%:
          more than one outlet says so, not proven true. Every report keeps the link to the original article.
        </p>
        <p className="text-sm text-wp-text2 mt-3 leading-relaxed">
          <Link href="/how-we-count" className={link}>How we count</Link> says exactly what the number means and what it
          cannot tell you.
        </p>

        <h2 id="name" className="text-base font-semibold text-wp-text mt-8">The name</h2>
        <p className="text-sm text-wp-text mt-1 leading-relaxed">{NAME_LINE}</p>

        <h2 className="text-base font-semibold text-wp-text mt-8">Open to read and to build on</h2>
        <p className="text-sm text-wp-text2 mt-1 leading-relaxed">
          The site is free to read. Its code is open source under the MIT license,{' '}
          <a href="https://github.com/World-Pulse/WorldPulse" target="_blank" rel="noopener noreferrer" className={link}>on GitHub</a>.
          Developers can use the <Link href="/developers" className={link}>API</Link>, and AI assistants can{' '}
          <Link href="/ai" className={link}>connect to WorldPulse</Link> to answer with the outlet counts.
        </p>

        <h2 className="text-base font-semibold text-wp-text mt-8">Contact</h2>
        <p className="text-sm text-wp-text2 mt-1 leading-relaxed">
          Email support@world-pulse.io, or find WorldPulse on X at{' '}
          <a href={`https://x.com/${X_HANDLE}`} target="_blank" rel="noopener noreferrer" className={link}>@{X_HANDLE}</a>.
          Questions about the site are answered in <Link href="/help" className={link}>Help &amp; FAQ</Link>.
        </p>
      </main>
    </div>
  )
}
