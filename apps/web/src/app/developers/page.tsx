'use client'

import { useState } from 'react'
import Link from 'next/link'
import { authHref } from '@/lib/auth-next'
import { PRO_PRICE_TEXT } from '@/lib/pro-plan'
import { CopyText } from '@/components/ai/CopyText'
import { Zap, Shield, Globe, Bot, MapPin, Unlock } from 'lucide-react'
import {
  API_BASE, LANGS, ENDPOINT_GROUPS, ACCESS_LABEL, getCodeExample, MAP_FEED_EXAMPLES,
  type Lang, type Endpoint,
} from './api-reference'

/** The MCP server's tools (apps/api/src/routes/mcp.ts) */
const MCP_TOOLS = [
  { name: 'top_stories', what: 'The stories the most outlets carry in the last 1 to 72 hours, optionally one country\'s' },
  { name: 'story', what: 'One story with every outlet and its reports, from a story or report id' },
  { name: 'search_reports', what: 'Reports about a subject, found by meaning' },
  { name: 'week', what: 'WorldPulse Week: a week\'s top stories and its busiest countries' },
  { name: 'check_link', what: 'An article\'s address: how many outlets reported its story, and which' },
  { name: 'under_reported', what: 'The crises with the fewest outlets for the people displaced (UNHCR), the last 7 days or a finished week' },
  { name: 'story_numbers', what: 'A story\'s numbers (the dead, the injured…), each with how many outlets give it' },
  { name: 'outlet', what: 'What a news website is: its country, its kind, state media or not' },
  { name: 'near', what: 'The reports pinned on the map near a place' },
  { name: 'country', what: 'A country right now: the outlets based there, its stories, under-reported or not' },
  { name: 'daily_brief', what: 'The Daily Briefing: the main developments and what to watch' },
  { name: 'entity', what: 'A person, organisation or place in the news: its stories, who it is in the news with' },
  { name: 'trend', what: 'How coverage of a country or an entity changed, day by day' },
  { name: 'check_claim', what: 'What the newsrooms report about a claim, with their counts and numbers (it rules nothing true or false)' },
  { name: 'breaking', what: 'The urgent reports of the last few hours, each with how many outlets carry its story' },
  { name: 'trending', what: 'Who and what is in the news most right now, against the day before' },
  { name: 'hotspots', what: 'Where serious reports of several kinds meet on the map' },
  { name: 'story_by_country', what: 'One story country by country: whose newsrooms carry it (state media marked) and how they headline it' },
  { name: 'shipping', what: 'Ships, ports, straits and navies, near any of 12 chokepoints' },
  { name: 'hazards', what: 'Earthquakes, volcanoes, tsunamis and large wildfires (USGS, NOAA, NASA)' },
  { name: 'latest', what: 'The newest verified reports, of one subject or one country' },
  { name: 'how_verified', what: 'How a story was checked: its outlets, then each comparison of what they report' },
  { name: 'story_timeline', what: 'Who reported a story first, the next outlets in order, and how long verification took' },
  { name: 'conflicts', what: 'Where conflict and military news is reported in the last 72 hours' },
  { name: 'internet_outages', what: 'Internet outages by country, from IODA (Georgia Tech)' },
  { name: 'connections', what: 'Who and what a person, organisation or place is named with, or the stories naming two of them' },
  { name: 'protests', what: 'Protests, strikes and unrest on the map in the last 48 hours, place by place' },
  { name: 'outbreaks', what: 'Disease outbreaks on the map in the last 72 hours, place by place' },
  { name: 'displacement', what: 'Refugees and people displaced on the map in the last 72 hours, place by place' },
  { name: 'who_covers', what: 'The newsrooms WorldPulse reads in a country: their kind, language, state media or not' },
  { name: 'day', what: 'One day\'s top stories, from the last 30 days, ranked by how many outlets reported each' },
  { name: 'unconfirmed', what: 'The newest serious reports no second outlet has confirmed yet: leads, not facts' },
  { name: 'newly_verified', what: 'Reports that just turned verified, with the second outlets that confirmed them' },
  { name: 'local_press', what: 'Stories the world reports while their own country\'s press barely appears among the outlets' },
  { name: 'site_check', what: 'Whether a website is a known AI content farm, and the reliability score WorldPulse gives it' },
  { name: 'quiet_places', what: 'The places whose news most rarely finds a second outlet, with the reports still waiting for one' },
  { name: 'story_languages', what: 'The languages a story is reported in, with its outlets in each' },
  { name: 'verified_in_languages', what: 'The newest reports in other languages than English that turned verified' },
  { name: 'languages_today', what: 'The languages the news came in: reports, countries and verified share for each' },
  { name: 'missed_in_english', what: 'Stories verified in other languages that WorldPulse found no English report of' },
  { name: 'military_aircraft', what: 'Military aircraft in the air now (adsb.lol), and the ones near a place' },
  { name: 'emergency_flights', what: 'Aircraft squawking an emergency, radio failure or hijack code now' },
  { name: 'live_cameras', what: 'Public traffic and weather cameras near a place, with their latest picture' },
  { name: 'busiest_countries', what: 'The countries with the most news in the last 24 hours' },
  { name: 'news_volume', what: 'How much news WorldPulse is reading: reports an hour and a day, outlets, countries' },
  { name: 'similar_reports', what: 'The reports closest in meaning to one report' },
  { name: 'reader_flags', what: 'What readers flagged on a report, and why' },
  { name: 'outlet_mix', what: 'What kinds of newsroom carry a story, state media among them' },
  { name: 'country_compare', what: 'Two countries side by side: reports, verified share, languages, newsrooms' },
  { name: 'space_weather', what: "NOAA's space weather alerts and the last day's storm levels" },
  { name: 'chokepoints_news', what: 'The shipping chokepoints named in the news, in seven languages' },
  { name: 'exploited_vulnerabilities', what: "CISA's newest Known Exploited Vulnerabilities, ransomware use marked" },
  { name: 'travel_advice', what: "A country's US State Department level and its US and UK travel notices" },
  { name: 'first_reporters', what: 'The outlets that most often report a story first' },
  { name: 'verification_speed', what: 'How fast stories find a second outlet: the median, the fastest, the slowest' },
  { name: 'topics_today', what: 'The topics of the news now, against the hours before' },
  { name: 'outlet_reports', what: "One outlet's newest reports, by its website" },
  { name: 'region_top_stories', what: "A region's top stories: Africa, the Americas, Asia, Europe, the Middle East, Oceania" },
  { name: 'rising_stories', what: 'New stories spreading fast: begun in the last hours, many outlets already' },
  { name: 'thin_coverage', what: 'The places WorldPulse reads few newsrooms in, by region' },
  { name: 'sanctions_actions', what: 'New US Treasury (OFAC) and EU sanctions actions' },
  { name: 'us_weather_alerts', what: 'US National Weather Service severe weather warnings' },
  { name: 'carrier_groups', what: "Where the US Navy's aircraft carriers were last reported" },
  { name: 'cyber_attacks', what: 'Cyber attacks in the news, by country, in seven languages' },
  { name: 'elections_watch', what: 'Where elections are in the news, by country' },
  { name: 'disaster_news', what: 'Disasters in the news, by country' },
  { name: 'state_media_stories', what: 'How much of the top stories state media carry' },
  { name: 'country_topics', what: "What a country's news is about, topic by topic" },
  { name: 'busiest_outlets', what: 'The outlets WorldPulse reads the most reports from' },
  { name: 'local_only_stories', what: "A country's stories only its own press is reporting" },
  { name: 'numbers_differ', what: 'Top stories whose outlets give different numbers for the dead, injured or missing' },
  { name: 'long_running_stories', what: 'The longest-running of the top stories' },
  { name: 'news_by_hour', what: 'The news hour by hour: reports, verified, serious' },
  { name: 'serious_places', what: 'The countries with the most serious reports now' },
  { name: 'state_media_outlets', what: 'The state-run outlets WorldPulse reads, by country' },
  { name: 'outlet_languages', what: 'The languages of the newsrooms WorldPulse reads' },
  { name: 'how_worldpulse_counts', what: 'How WorldPulse counts outlets and verifies stories, in quotable lines' },
  { name: 'worldpulse_status', what: 'Whether WorldPulse is up and reading the news' },
  { name: 'story_compare', what: 'Two stories side by side: outlets, countries, languages, verification' },
  { name: 'report_entities', what: 'The people, organisations and places a report names' },
  { name: 'topic_top_stories', what: "One topic's top stories (sports, health, elections…), of a country or region too" },
  { name: 'whats_new_today', what: "The top stories that were not among yesterday's" },
  { name: 'rising_countries', what: 'The countries whose news rose or fell the most' },
  { name: 'entity_compare', what: 'Two people, organisations or places side by side' },
  { name: 'outlet_compare', what: 'Two outlets side by side: reports, verified share, topics, places' },
  { name: 'outlet_profile', what: 'What an outlet reports about: its topics and places' },
  { name: 'coverage_stats', what: 'How much of the world WorldPulse reads, region by region' },
  { name: 'world_today', what: 'The world in the last 24 hours, in one answer' },
  { name: 'region_snapshot', what: 'A region in the last 24 hours, in one answer' },
  { name: 'find_outlet', what: 'Find a news outlet by name' },
  { name: 'most_global_stories', what: 'The stories with outlets from the most countries' },
  { name: 'country_rank', what: 'Where a country stands in the news, with its neighbours' },
  { name: 'compare_regions', what: 'Two regions side by side' },
  { name: 'topic_countries', what: "Where one topic's news is reported from" },
  { name: 'who_reports_on', what: 'The outlets reporting the most on a country, its own press against the rest' },
  { name: 'country_languages', what: "The languages a country's news comes in" },
  { name: 'news_by_day', what: 'The news day by day: reports, verified, serious' },
  { name: 'topic_trend', what: 'One topic day by day, the last week against the one before' },
  { name: 'region_topics', what: "What a region's news is about" },
  { name: 'tool_guide', what: 'Which tool answers which question' },
]
// Dec 4, 2026: the setup steps give the essentials set (the 28 most used tools, about a quarter of the tool
// descriptions an assistant reads for all 100); Cursor takes 40 tools at most. CLAUDE_ADD opens Claude's "Add custom
// connector" box filled in (claude.com/docs/connectors/building/directory-vs-custom)
const MCP_ESSENTIALS = 'https://api.world-pulse.io/mcp/essentials'
const MCP_CURSOR = `{"mcpServers":{"worldpulse":{"url":"${MCP_ESSENTIALS}"}}}`
const CLAUDE_CODE_ADD = `claude mcp add --transport http worldpulse ${MCP_ESSENTIALS}`
const CLAUDE_ADD = `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=WorldPulse&connectorUrl=${encodeURIComponent(MCP_ESSENTIALS)}`
// The smaller sets (routes/mcp.ts TOOL_SETS; a test checks these are the server's)
const MCP_SETS = [
  { id: 'essentials', what: 'The essentials: 28 of the most used tools' },
  { id: 'news', what: 'The news now, one story and checking: 39 tools' },
  { id: 'places', what: 'Countries, regions and topics: 38 tools' },
  { id: 'outlets', what: 'Outlets, people and organisations: 19 tools' },
  { id: 'live', what: 'Live layers (aircraft, ships, hazards) and government feeds: 16 tools' },
]

/* ──────────────────────────────────────────────────────────────────────── *
 *  WorldPulse Developer Portal                                            *
 *  Showcases the public API, code examples, and integration guides.       *
 *  Competitive differentiator — no competitor offers an open public API.  *
 *  The endpoint list and examples are in ./api-reference.ts (plan V3c).   *
 * ──────────────────────────────────────────────────────────────────────── */

/** The code is MIT licensed (the hosted API's and data's terms aren't set here) */
const LICENSE_URL = 'https://github.com/World-Pulse/WorldPulse/blob/main/LICENSE'

/**
 * What each plan allows (Dec 14, 2026; Devon: "I don't want to offer something on the website then try to sell
 * something different. It all needs to align"): the terms (app/terms) and the limits the API sets (lib/api-plan.ts,
 * lib/rate-limit-options.ts, lib/ai-crawlers.ts) in one table, said as the pricing page says them. Verified AI
 * crawlers keep 600 a minute free (Devon, Dec 14: "crawlers keep 600 a minute free. Whatever the page says, the
 * server should match")
 */
const PLAN_ROWS: [string, string, string, string][] = [
  ['Use', 'Personal, research, education and non-profit, with a link back', 'Also commercial use in your own work and products, with a link back', 'Also building on WorldPulse at scale, and reselling or redistributing the data'],
  ['API limits', '200 a minute per address (some endpoints fewer); verified AI crawlers 600', '600 a minute and 50,000 a day, on its own key', 'Set for your product'],
  ['Key', 'None needed: a free key counts like none', 'A Pro key', 'As agreed'],
  ['Support', 'Email', 'Priority email', 'As agreed'],
]

/* ── method badge colors ─────────────────────────────────────────────── */
function methodColor(m: string): string {
  switch (m) {
    case 'GET':    return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
    case 'POST':   return 'bg-blue-500/20 text-blue-400 border-blue-500/30'
    case 'PUT':    return 'bg-amber-500/20 text-amber-400 border-amber-500/30'
    case 'PATCH':  return 'bg-amber-500/20 text-amber-400 border-amber-500/30'
    case 'DELETE': return 'bg-red-500/20 text-red-400 border-red-500/30'
    default:       return 'bg-gray-500/20 text-gray-400 border-gray-500/30'
  }
}

/* ── components ──────────────────────────────────────────────────────── */

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="relative group">
      <button
        onClick={handleCopy}
        className="absolute top-3 right-3 px-2 py-1 rounded text-[11px] font-mono
          bg-[rgba(255,255,255,0.05)] text-wp-text3 hover:bg-[rgba(255,255,255,0.1)]
          hover:text-wp-text2 transition-all opacity-0 group-hover:opacity-100"
      >
        {copied ? 'Copied!' : 'Copy'}
      </button>
      <pre className="overflow-x-auto p-4 rounded-lg bg-[rgba(0,0,0,0.4)] border border-[rgba(255,255,255,0.06)]
        text-[13px] leading-relaxed font-mono text-wp-text2">
        <code>{code}</code>
      </pre>
    </div>
  )
}

function EndpointCard({ endpoint }: { endpoint: Endpoint }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="border border-[rgba(255,255,255,0.07)] rounded-lg overflow-hidden hover:border-[rgba(255,255,255,0.12)] transition-all">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-[rgba(255,255,255,0.02)] transition-all"
      >
        <span className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${methodColor(endpoint.method)}`}>
          {endpoint.method}
        </span>
        <code className="text-[13px] font-mono text-wp-cyan flex-1 min-w-0 truncate">
          {endpoint.path}
        </code>
        {endpoint.access === 'none' && (
          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex-shrink-0">
            FREE
          </span>
        )}
        {endpoint.access === 'signin' && (
          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500/10 text-amber-400 border border-amber-500/20 flex-shrink-0">
            SIGN-IN
          </span>
        )}
        {endpoint.access === 'apikey' && (
          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-purple-500/10 text-purple-400 border border-purple-500/20 flex-shrink-0">
            API KEY
          </span>
        )}
        <svg
          className={`w-4 h-4 text-wp-text3 transition-transform flex-shrink-0 ${expanded ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {expanded && (
        <div className="px-4 pb-4 pt-0 border-t border-[rgba(255,255,255,0.05)]">
          <p className="text-[13px] text-wp-text3 mt-3 mb-3">{endpoint.description}</p>

          <p className="text-[11px] text-wp-text3 mb-2 font-mono">
            Access: <span className="text-wp-text2">{ACCESS_LABEL[endpoint.access]}</span>
          </p>

          {endpoint.rateLimit && (
            <p className="text-[11px] text-wp-text3 mb-3 font-mono">
              Rate limit: <span className="text-wp-amber">{endpoint.rateLimit}</span>
            </p>
          )}

          {endpoint.params && endpoint.params.length > 0 && (
            <div className="mb-3">
              <p className="text-[11px] font-mono text-wp-text3 uppercase tracking-wider mb-2">Parameters</p>
              <div className="space-y-1">
                {endpoint.params.map(p => (
                  <div key={p.name} className="flex items-start gap-2 text-[12px]">
                    <code className="font-mono text-wp-cyan min-w-[80px]">{p.name}</code>
                    <span className="text-wp-text3 font-mono text-[11px] min-w-[50px]">{p.type}</span>
                    <span className="text-wp-text3">{p.description}</span>
                    {p.required && <span className="text-red-400 text-[10px] font-mono">required</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {endpoint.response && (
            <div>
              <p className="text-[11px] font-mono text-wp-text3 uppercase tracking-wider mb-2">Example Response</p>
              <CodeBlock code={endpoint.response} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/* ── main page ───────────────────────────────────────────────────────── */
export default function DevelopersPage() {
  const [activeLang, setActiveLang] = useState<Lang>('curl')
  const [activeGroup, setActiveGroup] = useState<string | null>(null)
  return (
    <div className="min-h-[calc(100vh-52px)] bg-wp-bg">
      {/* Hero */}
      <div className="relative overflow-hidden border-b border-[rgba(255,255,255,0.07)]">
        <div className="absolute inset-0 bg-gradient-to-b from-[rgba(0,212,255,0.04)] to-transparent pointer-events-none" />
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-20 relative">
          <div className="flex items-center gap-2 mb-4">
            <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-wp-cyan/10 text-wp-cyan border border-wp-cyan/20">
              v1.0
            </span>
            <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              PUBLIC API
            </span>
          </div>
          {/* the name written one way (Dec 7, 2026); capitals by the class, as they were */}
          <h1 className="text-3xl sm:text-5xl font-display text-wp-text1 mb-4 tracking-wide uppercase">
            WorldPulse Developer API
          </h1>
          {/* Dec 24, 2026 (Dot's AI-answer checks; Devon, 1:08 AM: "Yes"): "from 1,000+ outlets a day" became the sources
              WorldPulse reads, and the MCP server is named as free with no key, the question AI answers sent people to
              NewsMCP for. The second paragraph says what an outlet is, as /how-we-count does: copies count in the outlet
              count, once toward "verified" (the tagline's words stay the site's, tests/home-title) */}
          <p className="text-[15px] sm:text-[17px] text-wp-text3 max-w-2xl leading-relaxed mb-4">
            World stories with how many independent outlets reported each, from the 2,000+ news sources WorldPulse reads:
            verified stories, reliability scores, places and AI briefings, through a simple REST API and a free MCP server
            that needs no key or sign-up. The code is open source under the{' '}
            <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer" className="text-wp-cyan hover:underline">MIT license</a>.
          </p>
          <p className="text-[13px] text-wp-text3 max-w-2xl leading-relaxed mb-8">
            MCP server: <code className="font-mono text-wp-cyan">https://api.world-pulse.io/mcp</code> (also at
            world-pulse.io/mcp), read-only. An outlet is one website, counted once however many articles it runs on a story;
            a copy of the same article on another website still counts in the outlet count, since it carried the story, but
            copies count as one source toward “verified” (<Link href="/how-we-count" className="text-wp-cyan hover:underline">how
            we count</Link>).
          </p>

          {/* The MCP box (Dec 24, 2026; Dot's AI-answer checks in the shared Notion queue; Devon, 3:07 PM ET: "Yes"). Asked for a
              free MCP server for world news, none of four AI answers named WorldPulse unaided; asked about it, three gave the
              right address, and Google's gave both addresses as the homepage, without the path. So the opening shows the address
              to add, the full one apart, the limit (Brave's answer had said there was none), copyable setup lines, and says the
              homepage is not the address */}
          <section id="mcp-endpoint" aria-labelledby="mcp-endpoint-title" className="max-w-2xl mb-8 p-4 sm:p-5 rounded-lg border border-wp-cyan/25 bg-wp-cyan/[0.04] scroll-mt-24">
            <h2 id="mcp-endpoint-title" className="text-[12px] font-mono text-wp-cyan uppercase tracking-wider mb-2">
              Recommended MCP endpoint for AI assistants
            </h2>
            <CopyText text={MCP_ESSENTIALS} />
            <p className="text-[13px] text-wp-text3 leading-relaxed mt-2">
              The essentials set: 28 of the most used tools, which answer most questions. Free, no key or sign-up, read-only.
            </p>
            <ul className="mt-3 space-y-1.5 text-[13px] text-wp-text3 leading-relaxed">
              <li>
                <span className="text-wp-text2">Full server, all {MCP_TOOLS.length} tools:</span>{' '}
                <code className="font-mono text-wp-cyan break-all">https://api.world-pulse.io/mcp</code> (also at world-pulse.io/mcp).
              </li>
              <li>
                <span className="text-wp-text2">Limit:</span> 60 requests a minute per address (600 for the addresses Anthropic and
                OpenAI publish for Claude&apos;s and ChatGPT&apos;s tool calls).
              </li>
              <li>
                <span className="text-wp-text2">Not the homepage:</span> world-pulse.io on its own is the website, not an MCP endpoint.
                Add one of the addresses above, path included.
              </li>
            </ul>
            <p className="text-[12px] font-mono text-wp-text3 uppercase tracking-wider mt-4 mb-2">Set up</p>
            <div className="space-y-2 text-[13px] text-wp-text3">
              <p>
                Claude: add a custom connector with the address above and no sign-in, or{' '}
                <a href={CLAUDE_ADD} className="text-wp-amber underline" rel="noopener noreferrer" target="_blank">add WorldPulse to Claude in one click</a>.
              </p>
              <p>Claude Code:</p>
              <CopyText text={CLAUDE_CODE_ADD} />
              <p>
                JSON config, for Cursor (<code className="font-mono text-wp-cyan">.cursor/mcp.json</code>) and other apps that read
                an <code className="font-mono text-wp-cyan">mcpServers</code> file:
              </p>
              <CopyText text={MCP_CURSOR} />
              <p>
                <Link href="/ai" className="text-wp-cyan hover:underline">Step by step for Claude, ChatGPT and Gemini</Link>
                {' · '}
                <a href="#mcp" className="text-wp-cyan hover:underline">every tool, and smaller sets</a>
              </p>
            </div>
          </section>

          {/* The three plans first (Dec 14, 2026), the same as /pricing; the docs and the code below them */}
          <div className="flex flex-wrap gap-3">
            <a
              href="#quick-start"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-wp-cyan text-black font-medium text-[14px] hover:bg-wp-cyan/90 transition-all"
            >
              Start free
            </a>
            <Link
              href="/pricing#pro"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-[rgba(255,255,255,0.15)] text-wp-text2 font-medium text-[14px] hover:border-[rgba(255,255,255,0.3)] hover:text-wp-text1 transition-all"
            >
              Pro, {PRO_PRICE_TEXT} a month
            </Link>
            <Link
              href="/pricing#data-license"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-[rgba(255,255,255,0.15)] text-wp-text2 font-medium text-[14px] hover:border-[rgba(255,255,255,0.3)] hover:text-wp-text1 transition-all"
            >
              Data license
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-4 text-[13px]">
            <a
              href={`${API_BASE}/api/docs`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-wp-cyan hover:underline"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Interactive API Docs
            </a>
            <a
              href={`${API_BASE}/openapi.json`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-wp-cyan hover:underline"
            >
              OpenAPI file (JSON)
            </a>
            <a
              href="https://github.com/World-Pulse/WorldPulse"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-wp-cyan hover:underline"
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
              </svg>
              View on GitHub
            </a>
          </div>
        </div>
      </div>

      {/* Plans (Dec 14, 2026; Devon: "It all needs to align and make sense"): the same three plans as /pricing, first,
          said the way /pricing and the terms say them, with what the code does (apps/api/src/lib/api-plan.ts: Pro
          keys; lib/rate-limit-options.ts and lib/ai-crawlers.ts: 200 a minute, 600 for verified AI crawlers). The
          tiers were Public, Signed in and Pro from Oct 21, 2026, with a second plans section at the foot of the page */}
      <div id="plans" className="max-w-5xl mx-auto px-4 sm:px-6 py-10 border-b border-[rgba(255,255,255,0.07)] scroll-mt-24">
        <h2 className="font-display text-xl text-wp-text1 mb-2 tracking-wide">PLANS</h2>
        <p className="text-[14px] text-wp-text3 mb-6">Reading and personal use are free. Building a business on WorldPulse is Pro or a data license.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-wp-surface border border-[rgba(255,255,255,0.07)] rounded-xl p-5 flex flex-col">
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">FREE</span>
            </div>
            <h3 className="text-[16px] font-bold text-wp-text mb-1">Free</h3>
            <p className="text-[12px] text-wp-text3 mb-3">No key, no card. A free account adds a few things.</p>
            <ul className="space-y-1 text-[12px] text-wp-text3 mb-3 flex-1">
              <li>• Stories with their outlet counts, signals, search, feeds and the map feed</li>
              <li>• RSS / Atom / JSON Feed, OPML</li>
              <li>• The MCP server for AI assistants</li>
              <li>• Up to 200 requests a minute (some endpoints fewer); verified AI crawlers 600</li>
              <li>• With a free account: daily AI briefings, the following feed, up to 10 webhooks and API keys for the STIX export</li>
              <li>• Personal, research, education and non-profit use, with a link back</li>
            </ul>
            <Link href={authHref('register', '/developers')} className="text-[12px] text-wp-cyan hover:underline">Create a free account →</Link>
          </div>
          <div className="bg-wp-surface border border-wp-cyan/40 rounded-xl p-5 relative shadow-[0_0_20px_rgba(0,212,255,0.06)] flex flex-col">
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-wp-cyan/10 text-wp-cyan border border-wp-cyan/20">PRO · {PRO_PRICE_TEXT}/MO</span>
            </div>
            <h3 className="text-[16px] font-bold text-wp-text mb-1">Pro</h3>
            <p className="text-[12px] text-wp-text3 mb-3">For using WorldPulse at work.</p>
            <ul className="space-y-1 text-[12px] text-wp-text3 mb-3 flex-1">
              <li>• Everything in Free</li>
              <li>• A Pro key with its own budget: 600 requests a minute, 50,000 a day</li>
              <li>• Commercial use in your own work and products, with a link back</li>
              <li>• Priority support</li>
            </ul>
            <Link href="/pricing#pro" className="text-[12px] text-wp-cyan hover:underline">See Pro →</Link>
          </div>
          <div className="bg-wp-surface border border-wp-amber/30 rounded-xl p-5 relative flex flex-col">
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500/10 text-amber-400 border border-amber-500/20">LET&apos;S TALK</span>
            </div>
            <h3 className="text-[16px] font-bold text-wp-text mb-1">Data license</h3>
            <p className="text-[12px] text-wp-text3 mb-3">For AI companies and data teams building on WorldPulse at scale, and for reselling or redistributing its data.</p>
            <ul className="space-y-1 text-[12px] text-wp-text3 mb-3 flex-1">
              <li>• Everything in Pro</li>
              <li>• Every verified story with its WorldPulse Count, outlets, figures and places, at the volume your product needs</li>
              <li>• Resell or redistribute the data, for example as a feed inside a product you sell</li>
              <li>• Limits and terms set for your product</li>
            </ul>
            <Link href="/pricing#data-license" className="text-[12px] text-wp-cyan hover:underline">See the data license →</Link>
          </div>
        </div>
        {/* On a phone the table is wider than the screen: say that it scrolls, so the data license column isn't missed */}
        <p className="sm:hidden mt-6 text-[11px] text-wp-text3">Swipe the table sideways to see all three plans →</p>
        <div className="mt-2 sm:mt-6 overflow-x-auto">
          <table className="w-full min-w-[560px] text-[12px] text-wp-text3 border-collapse">
            <thead>
              <tr className="text-left text-wp-text2">
                <th className="py-2 pr-3 font-medium">What each plan allows</th>
                <th className="py-2 pr-3 font-medium">Free</th>
                <th className="py-2 pr-3 font-medium">Pro</th>
                <th className="py-2 font-medium">Data license</th>
              </tr>
            </thead>
            <tbody>
              {PLAN_ROWS.map(r => (
                <tr key={r[0]} className="border-t border-[rgba(255,255,255,0.07)] align-top">
                  <td className="py-2 pr-3 text-wp-text2">{r[0]}</td>
                  <td className="py-2 pr-3">{r[1]}</td>
                  <td className="py-2 pr-3">{r[2]}</td>
                  <td className="py-2">{r[3]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5 p-4 rounded-lg border border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.02)] text-[13px] text-wp-text3 leading-relaxed">
          <span className="text-wp-text1 font-medium">Using the data.</span>{' '}
          Personal, research, education and non-profit use of the hosted API is free, with a link back to world-pulse.io.
          Commercial use, in your own work and products, comes with <Link href="/pricing#pro" className="text-wp-cyan hover:underline">Pro</Link>, with a link back.
          Reselling or redistributing the data needs a data license: email <span className="text-wp-cyan select-all">support@world-pulse.io</span>.
          The code is open source under the{' '}
          <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer" className="text-wp-cyan hover:underline">MIT license</a>.
          {' '}What we keep about the people and apps that use it: the <Link href="/privacy" className="text-wp-cyan hover:underline">privacy policy</Link>.
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12">

        {/* Quick Start (the hero's "Start free" comes here) */}
        <section id="quick-start" className="mb-16 scroll-mt-24">
          <h2 className="text-xl font-display text-wp-text1 tracking-wide mb-6">QUICK START</h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 mb-8">
            {([
              { step: '1', title: 'No signup needed', desc: 'Public endpoints work immediately. Just make a GET request.' },
              // Keys are made on /developer, which this page didn't link (plan V3c)
              { step: '2', title: 'Get an API key', desc: 'Register an account, then create a key on the API keys page. Keys open the STIX export; endpoints marked SIGN-IN take your sign-in token instead.', link: { href: '/developer', label: 'Create an API key →' } },
              // (until Dec 14, 2026 it told readers the data was theirs; the terms say otherwise for commercial use and reselling)
              { step: '3', title: 'Build something', desc: 'Dashboards, bots, alerts, research tools, within your plan\'s terms.' },
            ] as { step: string; title: string; desc: string; link?: { href: string; label: string } }[]).map(s => (
              <div key={s.step} className="p-4 rounded-lg border border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.02)]">
                <div className="w-8 h-8 rounded-full bg-wp-cyan/10 text-wp-cyan flex items-center justify-center font-mono text-[14px] font-bold mb-3">
                  {s.step}
                </div>
                <h3 className="text-[14px] font-medium text-wp-text1 mb-1">{s.title}</h3>
                <p className="text-[13px] text-wp-text3 leading-relaxed">{s.desc}</p>
                {s.link && (
                  <Link href={s.link.href} className="inline-block mt-2 text-[13px] text-wp-cyan hover:underline">
                    {s.link.label}
                  </Link>
                )}
              </div>
            ))}
          </div>

          {/* Code Examples */}
          <div className="rounded-lg border border-[rgba(255,255,255,0.07)] overflow-hidden">
            <div className="flex items-center border-b border-[rgba(255,255,255,0.07)] bg-[rgba(0,0,0,0.2)]">
              {LANGS.map(lang => (
                <button
                  key={lang.id}
                  onClick={() => setActiveLang(lang.id)}
                  className={`px-4 py-2.5 text-[12px] font-mono font-medium transition-all border-b-2
                    ${activeLang === lang.id
                      ? 'text-wp-cyan border-wp-cyan bg-[rgba(0,212,255,0.05)]'
                      : 'text-wp-text3 border-transparent hover:text-wp-text2'
                    }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
            <CodeBlock code={getCodeExample(activeLang)} />
          </div>
        </section>

        {/* WorldPulse on your own map (Nov 30, 2026): the map feed, ready to paste into MapLibre or Leaflet */}
        <section className="mb-16" id="map-feed">
          <h2 className="text-xl font-display text-wp-text1 tracking-wide mb-2">ON YOUR MAP</h2>
          <p className="text-[14px] text-wp-text2 mb-6 max-w-[65ch]">
            Put WorldPulse&apos;s verified stories on your own map: <code className="text-wp-cyan font-mono">/api/v1/public/map-feed</code> is
            GeoJSON, open to any website and remade every 2 minutes. Each story is a point with its headline, how many independent
            outlets reported it, and its page on WorldPulse to link to.
          </p>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {MAP_FEED_EXAMPLES.map(ex => (
              <div key={ex.label} className="min-w-0">
                <h3 className="text-[13px] font-mono text-wp-text3 mb-2">{ex.label}</h3>
                <CodeBlock code={ex.code} />
              </div>
            ))}
          </div>
        </section>

        {/* Features Grid */}
        <section className="mb-16">
          <h2 className="text-xl font-display text-wp-text1 tracking-wide mb-6 uppercase">Why WorldPulse API</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {([
              // ("50K+ sources" until Oct 13, 2026; "1,000+ Outlets a Day" until Dec 24, 2026: the site reads 2,264 sources)
              { icon: Globe, title: '2,000+ News Sources', desc: 'Wire services, OSINT feeds, GDELT, government databases, and community reports — deduplicated, with every report checked against the others.' },
              { icon: Bot, title: 'AI Verification', desc: 'Multi-stage reliability scoring with transparent audit trails. Every score is explainable.' },
              { icon: MapPin, title: 'Geolocation', desc: 'PostGIS-powered spatial queries. Bounding box filters, hotspot detection, and convergence analysis.' },
              { icon: Zap, title: 'Real-Time', desc: 'WebSocket streaming for live signal updates. New events hit your app within seconds.' },
              // (until Dec 14, 2026 it left the data to the reader's own rules: true of a copy run on your own data, not of the hosted data)
              { icon: Unlock, title: 'Open Source', desc: 'The code is MIT licensed: self-host the whole stack with your own data. The hosted API and its data follow WorldPulse\'s terms.' },
              { icon: Shield, title: 'STIX 2.1 Export', desc: 'Threat intelligence in industry-standard format. Integrates with any TIP or SIEM.' },
            ] as const).map(f => (
              <div key={f.title} className="p-4 rounded-lg border border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.02)] hover:border-[rgba(255,255,255,0.12)] transition-all">
                <f.icon className="w-6 h-6 mb-3 text-wp-cyan" />
                <h3 className="text-[14px] font-medium text-wp-text1 mb-1">{f.title}</h3>
                <p className="text-[13px] text-wp-text3 leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* API Reference */}
        <section className="mb-16">
          <h2 className="text-xl font-display text-wp-text1 tracking-wide mb-2">API REFERENCE</h2>
          <p className="text-[14px] text-wp-text3 mb-6">
            Base URL: <code className="text-wp-cyan font-mono">{API_BASE}</code> — Responses are JSON, most of them{' '}
            <code className="text-wp-cyan font-mono">{'{ success, data }'}</code> plus a list&apos;s paging fields (on{' '}
            <code className="text-wp-cyan font-mono">/public/signals</code>:{' '}
            <code className="text-wp-cyan font-mono">total</code>, <code className="text-wp-cyan font-mono">total_exact</code>,{' '}
            <code className="text-wp-cyan font-mono">limit</code> and <code className="text-wp-cyan font-mono">offset</code>).
          </p>

          <div className="space-y-8">
            {ENDPOINT_GROUPS.map(group => (
              <div key={group.name}>
                <button
                  onClick={() => setActiveGroup(activeGroup === group.name ? null : group.name)}
                  className="w-full flex items-center gap-3 mb-3 group"
                >
                  <group.icon className="w-5 h-5" />
                  <h3 className="text-[15px] font-medium text-wp-text1 group-hover:text-wp-cyan transition-colors">
                    {group.name}
                  </h3>
                  <span className="text-[12px] text-wp-text3 font-mono">
                    {group.endpoints.length} endpoint{group.endpoints.length > 1 ? 's' : ''}
                  </span>
                  <div className="flex-1 border-b border-[rgba(255,255,255,0.05)]" />
                  <svg
                    className={`w-4 h-4 text-wp-text3 transition-transform ${activeGroup === group.name ? 'rotate-180' : ''}`}
                    fill="none" viewBox="0 0 24 24" stroke="currentColor"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
                <p className="text-[13px] text-wp-text3 mb-3 ml-8">{group.description}</p>

                {activeGroup === group.name && (
                  <div className="space-y-2 ml-8">
                    {group.endpoints.map(ep => (
                      <EndpointCard key={`${ep.method}-${ep.path}`} endpoint={ep} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Rate Limits & Auth */}
        <section className="mb-16">
          <h2 className="text-xl font-display text-wp-text1 tracking-wide mb-6">AUTHENTICATION & RATE LIMITS</h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="p-5 rounded-lg border border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.02)]">
              <h3 className="text-[14px] font-medium text-wp-text1 mb-3">Authentication</h3>
              <div className="space-y-2 text-[13px] text-wp-text3 leading-relaxed">
                <p>
                  Most endpoints work without signing in. Endpoints marked SIGN-IN take the{' '}
                  <code className="text-wp-cyan font-mono">accessToken</code> that{' '}
                  <code className="text-wp-cyan font-mono">POST /api/v1/auth/login</code> answers inside{' '}
                  <code className="text-wp-cyan font-mono">data</code> (it lasts 24 hours):
                </p>
                <code className="block p-2 rounded bg-[rgba(0,0,0,0.3)] font-mono text-[12px] text-wp-cyan">
                  Authorization: Bearer {'<accessToken>'}
                </code>
                <p>
                  Endpoints marked API KEY (the STIX export) take a key from the{' '}
                  <Link href="/developer" className="text-wp-cyan hover:underline">API keys page</Link>, sent as{' '}
                  <code className="text-wp-cyan font-mono">X-Api-Key: {'<key>'}</code>. A key won&apos;t work in place of a sign-in token, or the other way round.
                </p>
              </div>
            </div>

            <div className="p-5 rounded-lg border border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.02)]">
              <h3 className="text-[14px] font-medium text-wp-text1 mb-3">Rate Limits</h3>
              <div className="space-y-2 text-[13px] text-wp-text3">
                <div className="flex justify-between gap-3">
                  <span>The whole API, per signed-in user or per address</span>
                  <span className="font-mono text-wp-amber whitespace-nowrap">200 req/min</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Most endpoints, each (listed with it above)</span>
                  <span className="font-mono text-wp-amber whitespace-nowrap">30–60 req/min</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Sign-in endpoints</span>
                  <span className="font-mono text-wp-amber whitespace-nowrap">5 req/min</span>
                </div>
                {/* Dec 14, 2026 (Devon: "crawlers keep 600 a minute free. Whatever the page says, the server should
                    match"): what lib/rate-limit-options.ts and lib/api-plan.ts give them (hasAiAllowance, aiRouteMax) */}
                <div className="flex justify-between gap-3">
                  <span>A verified AI crawler (a bot of OpenAI, Anthropic, Perplexity, Apple, Meta, Parallel or Amazon, from an address its company publishes) or Claude&apos;s and ChatGPT&apos;s tool-call addresses, each address on its own: the whole API, and each read endpoint up to 10× its limit</span>
                  <span className="font-mono text-wp-amber whitespace-nowrap">600 req/min</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>A Pro key (<Link href="/pricing#pro" className="text-wp-cyan hover:underline">Pro</Link>), its own budget: the whole API, and each read endpoint up to 10× its limit</span>
                  <span className="font-mono text-wp-amber whitespace-nowrap">600 req/min</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>A Pro key, a day (resets at midnight UTC)</span>
                  <span className="font-mono text-wp-amber whitespace-nowrap">50,000 req</span>
                </div>
                <p className="text-[12px]">A free key counts like no key, and a sign-in doesn&apos;t raise the limits. Send a key as <code className="text-wp-cyan font-mono">X-Api-Key</code>.</p>
                <p className="text-[12px] mt-2 pt-2 border-t border-[rgba(255,255,255,0.05)]">
                  Rate limit headers (<code className="text-wp-cyan font-mono">X-RateLimit-Limit</code>,{' '}
                  <code className="text-wp-cyan font-mono">X-RateLimit-Remaining</code>) are included in every response.
                </p>
              </div>
            </div>

            {/* The one error body (plan V3f, lib/error-body.ts in the API) */}
            <div id="errors" className="sm:col-span-2 p-5 rounded-lg border border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.02)]">
              <h3 className="text-[14px] font-medium text-wp-text1 mb-3">Errors</h3>
              <div className="space-y-2 text-[13px] text-wp-text3 leading-relaxed">
                <p>Every error answers the same JSON, with the HTTP status:</p>
                <code className="block p-2 rounded bg-[rgba(0,0,0,0.3)] font-mono text-[12px] text-wp-cyan overflow-x-auto whitespace-pre">
                  {'{ "success": false, "code": "NOT_FOUND", "error": "Signal not found", "statusCode": 404 }'}
                </code>
                <p>
                  <code className="text-wp-cyan font-mono">code</code> is one word for the kind of error:{' '}
                  <span className="font-mono text-[12px]">BAD_REQUEST, VALIDATION_ERROR, UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT, RATE_LIMITED, INTERNAL_ERROR, UPSTREAM_ERROR, SERVICE_UNAVAILABLE</span>,
                  or an endpoint&apos;s own (such as <span className="font-mono text-[12px]">SOURCE_EXISTS</span>).{' '}
                  <code className="text-wp-cyan font-mono">error</code> says what went wrong, in words. Some errors carry more fields (a list of valid values, say).
                  The MCP server answers JSON-RPC errors instead.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* WebSocket */}
        <section className="mb-16">
          <h2 className="text-xl font-display text-wp-text1 tracking-wide mb-6">WEBSOCKET STREAMING</h2>
          <div className="p-5 rounded-lg border border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.02)]">
            {/* As apps/api/src/ws/handler.ts works (plan V3c): it doesn't reconnect
                clients, it drops those that don't answer its pings, and nothing
                sends signal.updated */}
            <p className="text-[13px] text-wp-text3 mb-4 leading-relaxed">
              Connect to <code className="text-wp-cyan font-mono">wss://api.world-pulse.io/ws</code> for real-time signal updates.
              Messages are JSON: <code className="text-wp-cyan font-mono">{'{ event, data, timestamp, id }'}</code>.
              The server sends a <code className="text-wp-cyan font-mono">ping</code> event every 30 seconds: answer each with{' '}
              <code className="text-wp-cyan font-mono">{'{"type":"pong"}'}</code>, or it closes the connection after 60 seconds without one.
              It doesn&apos;t reconnect for you: when the connection closes, open a new one after a short wait.
              To add channels, send <code className="text-wp-cyan font-mono">{'{"type":"subscribe","payload":{"channels":["all"]}}'}</code>.
            </p>
            <p className="text-[12px] font-mono text-wp-text3 uppercase tracking-wider mb-2">Event Types</p>
            <div className="space-y-1 text-[13px]">
              <div className="flex gap-3">
                <code className="text-wp-cyan font-mono min-w-[160px]">signal.new</code>
                <span className="text-wp-text3">A new report has been saved (it may not be verified yet)</span>
              </div>
              <div className="flex gap-3">
                <code className="text-wp-cyan font-mono min-w-[160px]">alert.breaking</code>
                <span className="text-wp-text3">A breaking news alert has been triggered</span>
              </div>
              <div className="flex gap-3">
                <code className="text-wp-cyan font-mono min-w-[160px]">trending.update</code>
                <span className="text-wp-text3">The trending topics have been updated</span>
              </div>
              <div className="flex gap-3">
                <code className="text-wp-cyan font-mono min-w-[160px]">post.new</code>
                <span className="text-wp-text3">A new feed post (subscribe to &quot;all&quot; to get every one)</span>
              </div>
              <div className="flex gap-3">
                <code className="text-wp-cyan font-mono min-w-[160px]">ping</code>
                <span className="text-wp-text3">The server&apos;s heartbeat: answer it with a pong</span>
              </div>
            </div>
          </div>
        </section>

        {/* MCP (plan 15, Oct 20, 2026): apps/api/src/routes/mcp.ts */}
        <section id="mcp" className="mb-16">
          <h2 className="text-xl font-display text-wp-text1 tracking-wide mb-6">AI ASSISTANTS (MCP)</h2>
          <div className="p-5 rounded-lg border border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.02)]">
            <p className="text-[13px] text-wp-text3 mb-4 leading-relaxed">
              AI assistants can ask WorldPulse directly. Its MCP server (MCP is the protocol assistants such as Claude use to call
              outside tools) is at <code className="text-wp-cyan font-mono">https://api.world-pulse.io/mcp</code>: no sign-up, no key,
              read-only. Most assistants do best with its essentials set, <code className="text-wp-cyan font-mono break-all">{MCP_ESSENTIALS}</code>{' '}
              (the 28 most used tools), which the setup steps below use. Every answer gives the outlet count, whether the story is verified and its world-pulse.io link, as text and as
              structured data. It allows 60 requests a minute per address (600 for the addresses Anthropic and OpenAI publish for Claude&apos;s and ChatGPT&apos;s tool calls, which many people share), and each tool call counts as a call to the route it asks.
            </p>
            <p className="text-[12px] font-mono text-wp-text3 uppercase tracking-wider mb-2">Tools</p>
            <div className="space-y-1 text-[13px] mb-5">
              {MCP_TOOLS.map(t => (
                <div key={t.name} className="flex gap-3">
                  <code className="text-wp-cyan font-mono min-w-[160px]">{t.name}</code>
                  <span className="text-wp-text3">{t.what}</span>
                </div>
              ))}
            </div>
            <p className="text-[12px] font-mono text-wp-text3 uppercase tracking-wider mb-2">Connect</p>
            <div className="space-y-2 text-[13px] text-wp-text3">
              <p>Step by step for Claude, ChatGPT, Gemini and other apps: <Link href="/ai" className="text-wp-amber underline">Use WorldPulse in Claude, ChatGPT or Gemini</Link>.</p>
              <p>Claude: Customize, Connectors, &ldquo;+ Add&rdquo;, &ldquo;Add custom connector&rdquo;; paste the essentials address and choose no sign-in. Then turn WorldPulse on in a chat (&ldquo;+&rdquo;, Connectors). Free accounts can add one custom connector. Or in one click: <a href={CLAUDE_ADD} className="text-wp-amber underline" rel="noopener noreferrer" target="_blank">Add WorldPulse to Claude</a>.</p>
              <p>Claude Code: <code className="text-wp-cyan font-mono break-all">claude mcp add --transport http worldpulse https://api.world-pulse.io/mcp/essentials</code></p>
              <p>Cursor, in <code className="text-wp-cyan font-mono">.cursor/mcp.json</code>: <code className="text-wp-cyan font-mono break-all">{MCP_CURSOR}</code></p>
            </div>
            {/* Nov 10, 2026: apps that take 40 tools at most (Cursor) and assistants that pick better among fewer */}
            <p className="text-[12px] font-mono text-wp-text3 uppercase tracking-wider mt-5 mb-2">Fewer tools</p>
            <p className="text-[13px] text-wp-text3 mb-2">For an app that takes 40 tools at most, connect one of these addresses instead: the same server, with one set of its tools.</p>
            <div className="space-y-1 text-[13px]">
              {MCP_SETS.map(s => (
                <div key={s.id} className="flex gap-3">
                  <code className="text-wp-cyan font-mono min-w-[160px] break-all">{`https://api.world-pulse.io/mcp/${s.id}`}</code>
                  <span className="text-wp-text3">{s.what}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* For AI companies (Dec 14, 2026): what the pricing page's FAQ and the terms say, where builders look. The
            plans themselves are at the top of the page (until Dec 14 a second, two-plan section stood here) */}
        <section id="ai-products" className="mb-16 scroll-mt-24">
          <h2 className="text-xl font-display text-wp-text1 tracking-wide mb-2">BUILDING AN AI PRODUCT?</h2>
          <p className="text-[14px] text-wp-text3 max-w-[65ch] leading-relaxed">
            AI assistants and crawlers are welcome within the published limits, and the MCP server needs no key. To go beyond
            those limits, or to resell or redistribute the data, a data license sets the limits and terms for your product:
            email <span className="text-wp-cyan select-all">support@world-pulse.io</span> with what you&apos;re building.{' '}
            <Link href="/pricing#data-license" className="text-wp-cyan hover:underline">See the data license →</Link>
          </p>
        </section>

        {/* Footer CTA */}
        <section className="text-center py-12 border-t border-[rgba(255,255,255,0.07)]">
          <h2 className="text-2xl font-display text-wp-text1 tracking-wide mb-3">READY TO BUILD?</h2>
          <p className="text-[14px] text-wp-text3 mb-6 max-w-lg mx-auto">
            WorldPulse&apos;s code is open source under the{' '}
            <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer" className="text-wp-cyan hover:underline">MIT license</a>.
            Start with the public API today: no key needed on the free plan.
          </p>
          <div className="flex justify-center gap-3 flex-wrap">
            {/* the interactive docs, where the API can be tried (it went to the code on GitHub until Dec 14, 2026) */}
            <a
              href={`${API_BASE}/api/docs`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-wp-cyan text-black font-medium text-[14px] hover:bg-wp-cyan/90 transition-all"
            >
              Try the API Now
            </a>
          </div>
        </section>
      </div>
    </div>
  )
}
