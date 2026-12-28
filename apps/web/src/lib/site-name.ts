/**
 * The site's one name and one address (Dec 7, 2026, Devon: "Lock in the name. Spell WorldPulse one way
 * everywhere"): WorldPulse, one word, at world-pulse.io. Said word for word where readers, search engines and AI
 * assistants look for what a site is: the About page, the structured data of the home and About pages
 * (disambiguatingDescription) and llms.txt, so WorldPulse isn't taken for others with a near name.
 *
 * Dec 28, 2026 (Devon, 12:37 AM: "Yes" to the fix): AI answer checks found two more taken for WorldPulse. Gemini, asked
 * in Spanish how to check a news link, cited tryworldpulse.com, an event-alert app; Duck.ai named WorldPulse and its
 * checker right but linked worldpulse.ai, a financial-data site. Both are named in the line too, plainly.
 */

import { SITE_NAME, SITE_URL } from './page-metadata'
import { X_HANDLE } from './share-links'

/** The line, the same wherever it is said */
export const NAME_LINE = 'WorldPulse is one word, and its only address is world-pulse.io. It is not World Pulse (worldpulse.org), WorldPulseWire, worldpulse.ai or tryworldpulse.com, and is not affiliated with any of them.'

/** WorldPulse as an organization (schema.org), with the line as what tells it apart; without @context, to nest it */
export function organizationJsonLd(description: string): Record<string, unknown> {
  return {
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_URL,
    logo: `${SITE_URL}/og-image.png`,
    description,
    disambiguatingDescription: NAME_LINE,
    sameAs: [`https://x.com/${X_HANDLE}`, 'https://github.com/World-Pulse/WorldPulse'],
  }
}
