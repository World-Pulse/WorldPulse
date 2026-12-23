import MapPage from './MapView'
import { initialData } from '@/lib/server-initial'

interface Hotspot {
  cellLat:       number
  cellLng:       number
  place:         string | null
  signalCount:   number
  categoryCount: number
  categories:    string[]
  sampleTitles?: string[]
  sampleIds?:    string[]
}

const CATEGORY_WORDS: Record<string, string> = { breaking: 'breaking news', other: 'other news' }

/**
 * The live map, and what it shows in words for readers without JavaScript (Dec 14, 2026). The map is drawn in the
 * browser, so AI crawlers, which don't run a page's code, got a frame and nothing of it (8 AI reads in the 10 days to
 * Dec 14). A <noscript> block gives every reader without JavaScript, people and crawlers alike, the busiest places of
 * the last 24 hours (the map's hotspots: GET /api/v1/signals/map/hotspots), each with its count, its topics and a few
 * of its stories. Readers with JavaScript get the map as before. Nothing is added when the API doesn't answer in time
 */
export default async function LiveMapPage() {
  // GET /signals/map/hotspots answers { success, data: { hotspots, hours, minCategoryCount, generatedAt } }
  const found = await initialData<{ hotspots: Hotspot[]; at: string }>('/api/v1/signals/map/hotspots?hours=24&min_categories=2&limit=25', body => {
    const d = (body as { data?: { hotspots?: unknown; generatedAt?: unknown } } | null)?.data
    if (!d || !Array.isArray(d.hotspots)) return null
    const hotspots = (d.hotspots as Hotspot[]).filter(h => h && h.place && Number.isFinite(h.signalCount))
    const at = typeof d.generatedAt === 'string' && !Number.isNaN(Date.parse(d.generatedAt)) ? d.generatedAt : new Date().toISOString()
    return { hotspots, at }
  }, 300_000, 5_000)
  const hotspots = found?.hotspots ?? null
  const asOf = found ? found.at.slice(11, 16) : ''
  return (
    <>
      <MapPage />
      {hotspots && hotspots.length > 0 && (
        <noscript>
          <section className="mx-auto max-w-3xl px-6 py-8 text-wp-text">
            <h2 className="text-xl font-semibold">Where the news is: the busiest places on the map in the last 24 hours</h2>
            <p className="mt-2 text-sm text-wp-text2">
              The live map needs JavaScript. As of {asOf} UTC, these are the places with the most reports pinned on it in the
              last 24 hours, the topics they span and a few of their stories.
            </p>
            <ol className="mt-4 space-y-3 text-sm">
              {hotspots.map(h => (
                <li key={`${h.cellLat},${h.cellLng}`}>
                  <strong>{h.place}</strong>: {h.signalCount.toLocaleString('en-US')} reports across {h.categoryCount}{' '}
                  {h.categoryCount === 1 ? 'topic' : 'topics'}
                  {Array.isArray(h.categories) && h.categories.length > 0 && <> ({h.categories.slice(0, 6).map(c => CATEGORY_WORDS[c] ?? c).join(', ')})</>}
                  {Array.isArray(h.sampleTitles) && h.sampleTitles.length > 0 && (
                    <ul className="ml-5 list-disc">
                      {h.sampleTitles.slice(0, 3).map((title, i) => {
                        const id = h.sampleIds?.[i]
                        return <li key={id ?? i}>{id ? <a href={`/signals/${id}`}>{title}</a> : title}</li>
                      })}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          </section>
        </noscript>
      )}
    </>
  )
}
