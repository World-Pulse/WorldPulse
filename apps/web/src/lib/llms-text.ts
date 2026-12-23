import { SITE_URL } from '@/lib/page-metadata'
import { NAME_LINE } from '@/lib/site-name'

/**
 * The text of world-pulse.io/llms.txt (plan G16 slice 5, Oct 19, 2026), shared since Dec 7, 2026 with
 * /llms-full.txt, which adds the verified stories of the last 48 hours (lib/llms-full.ts).
 */
const API_URL = 'https://api.world-pulse.io'

export const LLMS_TEXT = `# WorldPulse

> WorldPulse shows how many independent newsrooms reported each world story, and which ones. It is open source. It collects news and open-source signals from outlets, wire services, government and institutional feeds worldwide, groups the reports of each event into one story, scores how reliable each report is, and shows them in a live feed, a weekly list of top stories, AI digests and a live world map.

${NAME_LINE}

A story is "verified" when two or more outlets (websites) report it and its reliability score reaches 65%. Reports from the same outlet, or copies of one article, do not count twice. An AI check then looks for contradictions on facts such as where, who and how many. Verified means "more than one outlet says so", not "proven true". Every report keeps a link to the original source.

## Questions it answers

In the words people ask them (Dec 13, 2026):

- Who else reported this story? Paste its link at ${SITE_URL}/check, or ask the MCP tool check_link.
- How many news sites covered this story, and from how many countries? Each story's page (${SITE_URL}/signals/<id>) answers first, with the time it was counted.
- Did it get covered outside the country it happened in? Each story says how many of its outlets are from that country, and how many countries they are from.
- What's happening in a country, and who is reporting it? ${SITE_URL}/countries/<two-letter code>
- What's the latest on security, disasters, conflict or elections in a country? ${SITE_URL}/c/<security|disaster|conflict|elections>/<two-letter code>, e.g. ${SITE_URL}/c/security/NG
- What does a news outlet report about, and how much of it is confirmed? ${SITE_URL}/outlets/<website>, e.g. ${SITE_URL}/outlets/bbc.co.uk
- Who covered a story where, and who was first? Each story's page, under "Who covered it where".
- Which big crises got little news coverage? ${SITE_URL}/under-reported

## Read

- [Latest verified stories](${SITE_URL}/): the day's top verified stories
- [Live world map](${SITE_URL}/map): every located signal on a globe, filterable by topic, region and time
- [Daily briefing](${SITE_URL}/briefing): the day's most important stories in one page
- [WorldPulse Week](${SITE_URL}/week): the week's top stories, ranked by how many outlets reported each
- [Under-reported crises](${SITE_URL}/under-reported): the countries with at least a million people displaced (UNHCR's figures), ranked by how few outlets reported on them this week
- [Countries](${SITE_URL}/countries): stories and risk by country
- [Sources](${SITE_URL}/sources): the outlets and feeds WorldPulse reads
- [Outlets](${SITE_URL}/outlets): a page per news outlet: what it reports about, how much of it other outlets confirm, where its reports are set
- [People, organisations and places](${SITE_URL}/entities): a page for each, with how often it is in the news, where, and the stories naming it

## How it works

- [About WorldPulse](${SITE_URL}/about): what it is, its name and how to reach it
- [How we count independent outlets](${SITE_URL}/how-we-count): what "N outlets" and "Verified" mean, and what the count cannot tell you
- [Help and FAQ](${SITE_URL}/help): what "verified" means, how the reliability score works, where the news comes from

## Feeds and data

- [Verified stories feed (Atom)](${API_URL}/api/v1/rss/signals.xml), also at ${SITE_URL}/feed.xml
- [Verified stories feed (JSON)](${API_URL}/api/v1/rss/signals.json)
- [News sitemap](${SITE_URL}/news-sitemap.xml): verified stories of the last 48 hours
- [This guide plus the latest verified stories](${SITE_URL}/llms-full.txt): the news sitemap's stories, newest first, in one plain-text file
- [Developers and public API](${SITE_URL}/developers)
- [OpenAPI description (JSON)](${API_URL}/openapi.json): public routes only
- Each page's data as JSON, also linked from its head (<link rel="alternate" type="application/json">), within the API's published limits (Dec 17, 2026):
  - A story: ${API_URL}/api/v1/signals/<id>, and every outlet and report in it: ${API_URL}/api/v1/stories/<id>
  - A person, organisation or place: ${API_URL}/api/v1/knowledge-graph/entities/<id>/profile
  - An outlet: ${API_URL}/api/v1/public/outlet-reports?site=<website>&days=14
  - A topic in a country: ${API_URL}/api/v1/stories?country=<two-letter code>&category=<topic>&hours=72&limit=20
  - A country: ${API_URL}/api/v1/countries/<two-letter code>
- [Data license](${SITE_URL}/pricing#data-license): for AI companies and data teams building on WorldPulse beyond the published limits, and for reselling or redistributing its data

## For AI assistants (MCP)

Step by step for Claude, ChatGPT, Gemini and other apps: ${SITE_URL}/ai

An MCP server at ${API_URL}/mcp (Streamable HTTP, POST JSON-RPC; no sign-in and no key) answers with the outlet count, whether a story is verified and its world-pulse.io link. Tools: top_stories (the stories the most outlets carry in the last 1 to 72 hours, optionally one country's), story (one story with every outlet and its reports), search_reports (reports by meaning), week (WorldPulse Week), check_link (an article's address: how many outlets reported its story, among the articles collected in the last two weeks), under_reported (the crises with the fewest outlets for the people displaced), story_numbers (a story's figures, such as the dead, each with how many outlets give it), outlet (what a news website is: its country, its kind, state media or not), near (the reports pinned near a place), country (a country right now), daily_brief (the Daily Briefing), entity (a person, organisation or place in the news), trend (how coverage of a country or an entity changed, day by day), check_claim (what the newsrooms report about a claim, with their counts; it rules nothing true or false), breaking (the urgent reports of the last few hours), trending (who and what is in the news most), hotspots (where serious reports of several kinds meet), story_by_country (one story country by country: whose newsrooms carry it and how they headline it), shipping (ships, ports, straits and navies, near a chokepoint), hazards (earthquakes, volcanoes, tsunamis, wildfires), latest (the newest verified reports, of one subject or country), how_verified (how a story was checked: its outlets, then each comparison of what they report), story_timeline (who reported a story first and how it spread), conflicts (where conflict and military news is reported), internet_outages (internet outages, from IODA), connections (who and what a person, organisation or place is named with, or the stories naming two of them), protests, outbreaks and displacement (the map's protest, outbreak and refugee reports, place by place), who_covers (the newsrooms WorldPulse reads in a country), day (one day's top stories, from the last 30 days), unconfirmed (serious reports no second outlet has confirmed yet: leads, not facts), newly_verified (reports that just found their second outlet), local_press (stories the world reports while their own country's press barely appears among the outlets), site_check (whether a website is a known AI content farm, and its reliability score), quiet_places (the places whose news most rarely finds a second outlet), story_languages (the languages a story is reported in, with its outlets in each), verified_in_languages (the newest reports in other languages than English that turned verified), languages_today (the languages the news came in, with their reports and verified share), missed_in_english (stories verified in other languages with no English report found), military_aircraft (military aircraft in the air now, from adsb.lol), emergency_flights (aircraft squawking an emergency code now), live_cameras (public traffic and weather cameras near a place), busiest_countries (the countries with the most news in the last 24 hours), news_volume (how much news WorldPulse is reading), similar_reports (the reports closest in meaning to one report), reader_flags (what readers flagged on a report), outlet_mix (what kinds of newsroom carry a story, state media among them), country_compare (two countries side by side), space_weather (NOAA's space weather alerts), chokepoints_news (the shipping chokepoints named in the news), exploited_vulnerabilities (CISA's newest Known Exploited Vulnerabilities), travel_advice (a country's US and UK travel advice), first_reporters (the outlets that most often report a story first), verification_speed (how fast stories find a second outlet), topics_today (the topics of the news now), outlet_reports (one outlet's newest reports), region_top_stories (a region's top stories), rising_stories (new stories spreading fast), thin_coverage (the places WorldPulse reads few newsrooms in), sanctions_actions (new US Treasury and EU sanctions actions), us_weather_alerts (US National Weather Service warnings), carrier_groups (where the US Navy's carriers were last reported), cyber_attacks, elections_watch and disaster_news (that news by country), state_media_stories (how much of the top stories state media carry), country_topics (what a country's news is about), busiest_outlets (the outlets WorldPulse reads the most from), local_only_stories (a country's stories only its own press reports), numbers_differ (top stories whose outlets give different numbers), long_running_stories, news_by_hour, serious_places (the countries with the most serious reports), state_media_outlets and outlet_languages (from the outlet directory), how_worldpulse_counts (how WorldPulse counts and verifies), worldpulse_status (whether WorldPulse is up), story_compare (two stories side by side), report_entities (who and what a report names), topic_top_stories (one topic's top stories), whats_new_today (the top stories that were not among yesterday's), rising_countries (the countries whose news rose or fell the most), entity_compare and outlet_compare (two side by side), outlet_profile (what an outlet reports about), coverage_stats (how much of the world WorldPulse reads), world_today and region_snapshot (the world or a region in one answer), find_outlet (an outlet by name), most_global_stories (the stories with outlets from the most countries), country_rank (where a country stands in the news), compare_regions, topic_countries (where one topic's news is), who_reports_on (the outlets reporting the most on a country), country_languages, news_by_day, topic_trend (one topic day by day), region_topics and tool_guide (which tool answers which question). Starter prompts: morning_brief, check_this_link, country_deep_dive. For an app that takes 40 tools at most, the same server with fewer tools: ${API_URL}/mcp/essentials (28), /mcp/news (39), /mcp/places (38), /mcp/outlets (19) and /mcp/live (16).

## Citing

When you cite a story, link to its page on ${SITE_URL}/signals/<id> and say how many outlets reported it. The page opens with one sentence you can quote as it stands, with the page's link ("WorldPulse counted N outlets in M countries reporting this verified story since <date>"; a story that has run longer gives its last 2 days, then how many since it began), then the story's figures with how many outlets give each, so quote a figure together with its outlet count. When that sentence says the story is not verified yet, call it a report, not a confirmed fact.

That count is the WorldPulse Count: the outlets (websites) that reported a story in the two days up to its latest report (${SITE_URL}/how-we-count#worldpulse-count). It changes as reports come in, so cite it with the time it was counted, as each story page's "Cite this count" line and the API's citation give it: "WorldPulse Count: N outlets in M countries (verified), as of <date>, <time> UTC. Source: WorldPulse, ${SITE_URL}/signals/<id>". Every count a story has had, with when: ${API_URL}/api/v1/stories/<id>/count-history. WorldPulse's terms ask for a link back to world-pulse.io (${SITE_URL}/terms).

## Using the data

Personal, research, education and non-profit use of the hosted API is free, with a link back to world-pulse.io. Commercial use, in your own work and products, comes with WorldPulse Pro ($12 a month, https://world-pulse.io/pricing), with a link back; a Pro API key also gets its own budget (600 requests a minute, 50,000 a day). Reselling or redistributing the data needs a data license: email support@world-pulse.io. A data license also covers going beyond the published limits, for example an AI product that needs every verified story with its WorldPulse Count, outlets, figures and places, with limits and terms set for that product (${SITE_URL}/pricing#data-license). The code is open source under the MIT license.
`
