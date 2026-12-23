import PatentsView, { type PatentsData } from './PatentsView'
import { initialData } from '@/lib/server-initial'

/**
 * Patents, built on the server (Dec 14, 2026): the last 30 days are fetched here, at the address the view asks for by
 * default, so the page's data, or its notice that patent tracking is paused, is in the page itself
 */
export default async function PatentsPage() {
  const data = await initialData<PatentsData>('/api/v1/patents?window=30d&limit=100', body => {
    const b = body as PatentsData | null
    return b && typeof b === 'object' && typeof b.total_patents === 'number' ? b : null
  })
  return <PatentsView initialData={data} />
}
