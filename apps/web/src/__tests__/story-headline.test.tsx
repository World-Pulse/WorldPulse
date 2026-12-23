/**
 * The headline a story's page leads with (Dec 12, 2026; lib/story-headline.ts): the outside review found the page the
 * Princess Diana "revenge dress" story's citation names (its first verified report) still saying the dress "returns
 * to auction" days after it sold. Devon, 5:14 PM: "Keep the canonical URL and citation. For this story, lead with the
 * verified sale. Put the buyer's plans under 'Latest update' and keep the auction announcement in the timeline."
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ urls: [] as string[], bodies: {} as Record<string, unknown>, drawn: [] as unknown[] }))
vi.mock('@/lib/server-fetch', () => ({
  cachedFetch: vi.fn(async (url: string) => {
    h.urls.push(url)
    const key = Object.keys(h.bodies).find(k => url.includes(k))
    const body = key ? h.bodies[key] : null
    return { status: body ? 200 : 404, ok: Boolean(body), json: async () => body }
  }),
}))
vi.mock('next/og', () => ({
  ImageResponse: class { constructor(el: unknown) { h.drawn.push(el) } },
}))
vi.mock('@/lib/card-draw', () => ({ drawnFirst: async (first: () => unknown) => first() }))
vi.mock('@/lib/story-card', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/story-card')>()), cardFonts: async () => [] }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }), usePathname: () => '/signals/x', useSearchParams: () => new URLSearchParams() }))

const { storyHeadline } = await import('@/lib/story-headline')
const { newsArticleJsonLd } = await import('@/lib/page-metadata')
const { storyCardImage } = await import('@/lib/story-card-image')
const { SignalDetailClient } = await import('@/app/signals/[id]/SignalDetailClient')
const { renderToStaticMarkup } = await import('react-dom/server')

const PAGE = '399d008a-af2d-4cf7-8778-96c88a4b677e'
const SALE = 'fefcb299-d511-4423-9fd1-15a13399113f'
const LEAD = '699ebf2c-bd42-425f-896a-269299f570c2'
const FIRST = 'Princess Diana’s ‘Revenge Dress’ Returns To Auction After Nearly 30 Years'
const SOLD = 'Princess Diana’s ‘revenge dress’ sells for record $7.2 million at auction'
const SOLD_SUMMARY = 'Princess Diana’s sleek black “revenge dress” sold at auction on Wednesday for just under $7.2 million including commission.'
const LATEST = 'What The Princess Diana ‘Revenge Dress’ Buyer Plans To Do With It'
const STORY = { headline: { id: SALE, title: SOLD, summary: SOLD_SUMMARY }, latest: { id: LEAD, title: LATEST } }

beforeEach(() => { h.urls = []; h.bodies = {}; h.drawn = [] })

describe('storyHeadline', () => {
  it("leads the story's one page with its pinned sale, the buyer's plans as its latest update", () => {
    expect(storyHeadline({ id: PAGE, title: FIRST }, PAGE, STORY)).toEqual({
      headline: SOLD, original: FIRST, summary: SOLD_SUMMARY, latest: { id: LEAD, title: LATEST },
    })
  })

  it('a follow-up never takes the headline: without a pin the page keeps its own, and shows no latest update', () => {
    // the story's latest headline alone (no pin) changes nothing: the rule is per story until one is tested sitewide
    expect(storyHeadline({ id: PAGE, title: FIRST }, PAGE, { headline: null, latest: { id: LEAD, title: LATEST } }))
      .toEqual({ headline: FIRST, original: null, summary: null, latest: null })
    expect(storyHeadline({ id: PAGE, title: FIRST }, PAGE, null).headline).toBe(FIRST)
  })

  it("keeps a report's own headline on every other page, and when the pin says the same", () => {
    expect(storyHeadline({ id: LEAD, title: LATEST }, PAGE, STORY)).toEqual({ headline: LATEST, original: null, summary: null, latest: null })
    expect(storyHeadline({ id: SALE, title: SOLD }, PAGE, STORY).original).toBeNull()
    // no canonical page named, or the pin is the page's own report, or the same words
    expect(storyHeadline({ id: PAGE, title: FIRST }, undefined, STORY).original).toBeNull()
    expect(storyHeadline({ id: PAGE, title: FIRST }, PAGE, { headline: { id: PAGE, title: SOLD } }).original).toBeNull()
    expect(storyHeadline({ id: PAGE, title: FIRST }, PAGE, { headline: { id: SALE, title: 'princess diana’s revenge dress returns to auction after nearly 30 years!' } }).original).toBeNull()
  })

  it('shows no latest update that repeats the headline or the first report', () => {
    expect(storyHeadline({ id: PAGE, title: FIRST }, PAGE, { ...STORY, latest: { id: LEAD, title: SOLD.toUpperCase() } }).latest).toBeNull()
    expect(storyHeadline({ id: PAGE, title: FIRST }, PAGE, { ...STORY, latest: { id: SALE, title: LATEST } }).latest).toBeNull()
    expect(storyHeadline({ id: PAGE, title: FIRST }, PAGE, { headline: STORY.headline }).latest).toBeNull()
  })

  it('structured data: the sale, with the first report as alternativeHeadline', () => {
    const ld = newsArticleJsonLd({ id: PAGE, title: SOLD, alternativeHeadline: FIRST, description: 'd' })
    expect(ld).toMatchObject({ headline: SOLD, alternativeHeadline: FIRST, url: `https://world-pulse.io/signals/${PAGE}` })
    expect(newsArticleJsonLd({ id: PAGE, title: FIRST, description: 'd' })).not.toHaveProperty('alternativeHeadline')
  })
})

describe('the share picture', () => {
  const signal = { title: FIRST, severity: 'low', category: 'culture', status: 'verified', firstReported: '2026-12-08T17:31:31.676Z' }
  const drawnHeadline = () => (h.drawn[0] as { props: { text: { headline: string } } }).props.text.headline

  it("draws the pinned headline on the story's one page", async () => {
    h.bodies = {
      [`/api/v1/signals/${PAGE}`]: { data: signal },
      [`/api/v1/stories/outlets?ids=${PAGE}`]: { data: { stories: { [PAGE]: { outlets: 87, verified: true, countries: 42, canonicalId: PAGE } } } },
      [`/api/v1/stories/${PAGE}`]: { data: STORY },
    }
    await storyCardImage(PAGE)
    expect(drawnHeadline()).toBe(SOLD)
  })

  it("draws a report's own headline elsewhere, without asking for the story", async () => {
    h.bodies = {
      [`/api/v1/signals/${LEAD}`]: { data: { ...signal, title: LATEST } },
      [`/api/v1/stories/outlets?ids=${LEAD}`]: { data: { stories: { [LEAD]: { outlets: 87, verified: true, countries: 42, canonicalId: PAGE } } } },
    }
    await storyCardImage(LEAD)
    expect(drawnHeadline()).toBe(LATEST)
    expect(h.urls.some(u => u.includes(`/api/v1/stories/${LEAD}`) && !u.includes('outlets'))).toBe(false)
  })
})

describe("the story's page", () => {
  const signal = {
    id: PAGE, title: FIRST, summary: 'Kim Kardashian has said she’s got her eye on the upcoming Princess Diana “revenge dress” auction.',
    severity: 'low', category: 'culture', status: 'verified', createdAt: '2026-12-08T17:31:31.676Z', firstReported: '2026-12-08T17:31:31.676Z',
    tags: [], sources: [], originalUrls: ['https://example.com/a'], viewCount: 0, postCount: 0, reliabilityScore: 0.8, verifications: [],
  } as never
  const header = (html: string) => html.slice(html.indexOf('<h1'), html.indexOf('aria-label="Who reported it"'))

  it("leads with the sale, the buyer's plans under Latest update, and the sale's summary under them", () => {
    const html = header(renderToStaticMarkup(
      <SignalDetailClient signal={signal} headline={SOLD} headlineSummary={SOLD_SUMMARY} latestUpdate={{ id: LEAD, title: LATEST }} related={[]} initialPosts={[]} postsTotal={0} />,
    ))
    expect(html).toContain(`<h1 class="text-[22px] lg:text-[26px] font-bold leading-[1.3] text-wp-text">${SOLD}</h1>`)
    expect(html).toContain(`Latest update:</span> <a class="hover:text-wp-amber" href="/signals/${LEAD}">${LATEST}</a>`)
    expect(html).toContain(SOLD_SUMMARY.replace(/“|”/g, c => c))
    // the auction announcement isn't in the header: it stays in the timeline
    expect(html).not.toContain('Returns To Auction')
    expect(html).not.toContain('Kim Kardashian')
  })

  // Dec 13, 2026 (the headline rule's downsides, Devon, 11:56 AM: "How do we add these new features but avoid the
  // downsides"): a headline from another report without a summary of its own shows none, never the page's own, which
  // can be in another language or about another event
  it("under a headline from another report that has no summary, no summary: never the page's own", () => {
    const html = header(renderToStaticMarkup(
      <SignalDetailClient signal={signal} headline={SOLD} headlineSummary={null} latestUpdate={{ id: LEAD, title: LATEST }} related={[]} initialPosts={[]} postsTotal={0} />,
    ))
    expect(html).toContain(`>${SOLD}</h1>`)
    expect(html).not.toContain('Kim Kardashian')
  })

  it('a page not pinned leads with its own headline and summary, with no latest update', () => {
    const html = header(renderToStaticMarkup(<SignalDetailClient signal={signal} related={[]} initialPosts={[]} postsTotal={0} />))
    expect(html).toContain(`>${FIRST}</h1>`)
    expect(html).toContain('Kim Kardashian')
    expect(html).not.toContain('Latest update')
  })
})
