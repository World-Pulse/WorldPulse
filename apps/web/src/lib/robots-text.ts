import { SITE_URL } from './page-metadata'

/**
 * world-pulse.io/robots.txt (plan G2, Oct 11, 2026): until then the address
 * fell through to the profile page ([handle]) and answered with HTML. Search
 * engines and AI assistants may read every public page; account, admin,
 * embed and search-result pages stay out of search results. ("/developer$"
 * is the API-key page only: a plain "/developer" would also block /developers.)
 *
 * Oct 19, 2026 (Devon: "Ask AionBot to stop, only if there isn't a way to
 * monetize them"): AionBot is asked to stay away. It read 4,616 pages by noon
 * that day, more than any other bot; nobody names who runs it (Udger: "Unknown
 * Author", a web scraper on Oracle Cloud since Aug 2026), it isn't in any
 * pay-to-crawl marketplace and it sends no readers, so there is no one to
 * charge. Crawler directories say it obeys robots.txt. Every other bot reads
 * as before; machines that want the stories in bulk have the API (/llms.txt
 * points there).
 *
 * Oct 21, 2026 (Devon: "Yes proceed to block it"): it didn't obey (6,677 pages
 * between 8 PM ET on Oct 20 and 7:25 AM the next morning), so nginx answers it
 * 403 everywhere but this file (nginx/conf.d/worldpulse.conf, $blocked_bot).
 *
 * Dec 10, 2026 (Devon: "Ok on all of these plus what's already planned"): the
 * file says what WorldPulse's pages may be used for, in Cloudflare's Content
 * Signals format: yes to search and yes to AI training. Use in AI answers
 * (ai-input) is left unset on purpose: WorldPulse's terms ask for credit there
 * (its citation line and a link), and a blanket yes would say otherwise. The
 * line sits right under `User-Agent: *`, where Cloudflare puts it; crawlers
 * that don't know it ignore it (Google lists it among unsupported rules), and
 * it changes nothing about which pages may be fetched. Next's robots.ts can't
 * write a line of its own, so the file is plain text served by
 * app/robots.txt/route.ts, the same rules in the same order as before.
 *
 * Dec 10, 2026, 7:45 PM ET (Devon, asked whether to add it: "Yes"): the same
 * yes to AI training in the shared format the AI companies are adopting (the
 * IETF AI preferences draft, draft-kelley-aipref): a group of its own for the
 * made-up user agent `__usage_ai-training`, where `Allow: /` means in favor
 * of training on the whole site (Disallow would mean against, no group means
 * no preference, and a `*` group doesn't count). No crawler has that name, so
 * it changes nothing about which pages may be fetched either.
 */

/** Pages kept out of search results, for every crawler (prefixes; a "$" ends one) */
export const ROBOTS_DISALLOW = [
  '/api/', '/admin', '/settings', '/auth/', '/onboarding', '/embed', '/developer$', '/developer/', '/alerts', '/search',
]

/** What the pages may be used for once fetched (contentsignals.org): search and AI training yes, AI answers unset */
export const CONTENT_SIGNAL = 'search=yes, ai-train=yes'

/** The AI preferences draft's user agent for training: its own group, `Allow: /` = in favor of training */
export const AI_TRAINING_AGENT = '__usage_ai-training'

/** The whole robots.txt, for a site address with no trailing slash */
export function robotsText(site: string = SITE_URL): string {
  return [
    'User-Agent: *',
    `Content-Signal: ${CONTENT_SIGNAL}`,
    'Allow: /',
    ...ROBOTS_DISALLOW.map(path => `Disallow: ${path}`),
    '',
    'User-Agent: AionBot',
    'Disallow: /',
    '',
    `User-Agent: ${AI_TRAINING_AGENT}`,
    'Allow: /',
    '',
    `Host: ${site}`,
    `Sitemap: ${site}/sitemap.xml`,
    `Sitemap: ${site}/news-sitemap.xml`,
    '',
  ].join('\n')
}
