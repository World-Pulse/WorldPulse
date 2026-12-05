import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { SatellitePasses } from '@/app/signals/[id]/SatellitePasses'

// Satellite passes over a story's place (Dec 1, 2026): nothing is loaded or worked out until the reader asks
describe('SatellitePasses', () => {
  it('offers the passes, as a button, in the page as first sent', () => {
    const html = renderToStaticMarkup(<SatellitePasses lat={50.45} lng={30.52} />)
    expect(html).toContain('When do imaging satellites pass over here?')
    expect(html).toContain('<button type="button"')
    expect(html).not.toContain('Next imaging satellite passes')
  })
})
