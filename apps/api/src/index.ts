import Fastify, { type FastifyError } from 'fastify'
import { errorReply } from './lib/error-reply'
import { registerErrorBody } from './lib/error-body'
import { countRefusal } from './lib/refusals'
import { countOutsideUse } from './lib/outside-use'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import jwt from '@fastify/jwt'
import rateLimit from '@fastify/rate-limit'
import websocket from '@fastify/websocket'
import swagger from '@fastify/swagger'
import swaggerUI from '@fastify/swagger-ui'
import rawBody from 'fastify-raw-body'
import { redis } from './db/redis'
import { db } from './db/postgres'
import { registerFeedRoutes } from './routes/feed'
import { registerStoryRoutes, startWeekWarmer, stopWeekWarmer } from './routes/stories'
import { registerCoverageGapRoutes } from './routes/coverage-gap'
import { startCoverageGapWarmer, stopCoverageGapWarmer } from './lib/coverage-gap'
import { startToolAnswerWarmer } from './routes/public-insights'
import { registerAuthRoutes } from './routes/auth'
import { registerPostRoutes } from './routes/posts'
import { registerSignalRoutes, startWorldMapWarmer, stopWorldMapWarmer } from './routes/signals'
import { registerSearchRoutes } from './routes/search'
import { registerUserRoutes } from './routes/users'
import { registerAlertRoutes } from './routes/alerts'
import { registerAnalyticsRoutes } from './routes/analytics'
import { loadEngine } from './lib/engine-loader'
import { registerCommunityRoutes } from './routes/communities'
import { registerPollRoutes } from './routes/polls'
import { registerSourceRoutes } from './routes/sources'
import { registerAdminRoutes } from './routes/admin'
import { registerDeveloperRoutes } from './routes/developer'
import { registerEmbedRoutes } from './routes/embed'
import { registerStixRoutes } from './routes/stix'
import { registerPublicRoutes } from './routes/public'
import { registerPublicInsightRoutes } from './routes/public-insights'
import { registerNotificationRoutes } from './routes/notifications'
import { registerPushRoutes } from './routes/push'
import { registerUploadRoutes } from './routes/uploads'
import { registerBriefingRoutes } from './routes/briefings'
import { registerBriefingDailyRoutes } from './routes/briefing'
import { registerPersonalizationRoutes } from './routes/personalization'
import { registerDisputeRoutes } from './routes/disputes'
import { registerCountryRoutes } from './routes/countries'
import { registerBreakingRoutes } from './routes/breaking'
import { registerTradeRoutes } from './routes/trade'
import { registerCommodityRoutes } from './routes/commodities'
import { registerEconomyRoutes } from './routes/economy'
import { registerShippingNewsRoutes } from './routes/shipping-news'
import { registerFactCheckRoutes } from './routes/fact-checks'
import { registerCameraRoutes } from './routes/cameras'
import { registerAircraftRoutes } from './routes/aircraft'
import { registerPatentRoutes } from './routes/patents'
import { registerMaritimeRoutes } from './routes/maritime'
import { registerThreatsRoutes }  from './routes/threats'
import { registerJammingRoutes }  from './routes/jamming'
import { registerHazardsRoutes }  from './routes/hazards'
import { registerOutagesRoutes }  from './routes/outages'
import { registerThreadRoutes }   from './routes/threads'
import { registerEntityRoutes }  from './routes/entities'
import knowledgeGraphRoutes       from './routes/knowledge-graph'
import { registerAdminKafkaRoutes } from './routes/admin-kafka'
import { registerSlopRoutes } from './routes/slop'
import { registerRssRoutes } from './routes/rss'
import { registerBundleRoutes } from './routes/bundles'
import { registerSourcePacksRoutes } from './routes/source-packs'
import { registerBiasCorrectionsRoutes } from './routes/bias-corrections'
import { registerBillingRoutes } from './routes/billing'
import { registerDigestRoutes, registerAdminDigestRoutes } from './routes/digest'
import { registerFinanceRoutes } from './routes/finance'
import { registerSanctionsRoutes } from './routes/sanctions'
import { registerSpaceWeatherRoutes } from './routes/space-weather'
import { registerCyberRoutes }        from './routes/cyber'
import { registerPolymarketRoutes }   from './routes/polymarket'
import { registerAIInfrastructureRoutes } from './routes/ai-infrastructure'
import { registerWindRoutes }             from './routes/wind'
import { registerTimelineRoutes }        from './routes/timeline'
import underseaCablesPlugin              from './routes/undersea-cables'
import governancePlugin                  from './routes/governance'
import foodSecurityPlugin                from './routes/food-security'
import digitalRightsPlugin               from './routes/digital-rights'
import waterSecurityPlugin               from './routes/water-security'
import laborRightsPlugin                 from './routes/labor-rights'
import { registerMapOgRoutes }           from './routes/map/og'
import { registerMapTopicRoutes }        from './routes/map/topics'
import { registerEarthFeedRoutes, registerSatelliteMapRoute } from './routes/map/earth-feeds'
import { registerSeaFeedRoutes } from './routes/map/sea-feeds'
import { registerMapSatelliteRoutes }    from './routes/map/satellites'
import { registerClaimsRoutes }          from './routes/claims'
import { registerPulseRoutes }           from './routes/pulse'
import { registerMcpRoutes, registerAiToolsUseRoute } from './routes/mcp'
import { registerIndexNowRoutes } from './routes/indexnow'
import { registerWSHandler, startRedisSubscriber } from './ws/handler'
import { registerGraphQL } from './graphql'
import { metricsPlugin } from './middleware/metrics'
import { requestLoggerPlugin } from './middleware/request-logger'
import { securityPlugin } from './middleware/security'
import { cloudflareMiddlewarePlugin } from './middleware/cloudflare'
import { rateLimitOptions } from './lib/rate-limit-options'
import { registerApiPlans } from './lib/api-plan'
import { startOpenAiRefresh } from './lib/ai-platforms'
import { registerHealthRoutes } from './routes/health'
import { registerStatusRoutes } from './routes/status'
import { logger } from './lib/logger'
import { initSentry, flushSentry, captureException } from './lib/sentry'
import { setupSearchIndexes } from './lib/search'
import { runStartupBackfill, syncRecentSignalsOnStartup, catchUpVerifiedSignals } from './lib/search-backfill'
import { startReindexDrain } from './lib/search-reindex'
import { connectSearchProducer, disconnectSearchProducer } from './lib/search-events'
import { startSearchConsumer, stopSearchConsumer } from './lib/search-consumer'
import { initClickHouse } from './lib/search-analytics'
import { startDispatcher, stopDispatcher } from './lib/alert-dispatcher'
import { startAlertDigests, stopAlertDigests } from './lib/alert-digest'
import { startAlertScan, stopAlertScan } from './lib/alert-scan'
import { ensurePushTable, startPushScan, stopPushScan } from './lib/push-scan'
import { startPulseScheduler, stopPulseScheduler } from './lib/pulse/scheduler'
import { startSummaryPass, stopSummaryPass } from './lib/summary-pass'
import { runsBackgroundJobs } from './lib/background-jobs'
import { ensureSubscribersTable } from './lib/subscribers'
import { ensureWaitlistTable } from './lib/pro-waitlist'
import { registerProWaitlistRoutes } from './routes/pro-waitlist'
import { ensureStoryFollowsTable } from './lib/story-follows'
import { ensureContentReportsTable } from './lib/content-reports'
import { registerStoryFollowRoutes } from './routes/story-follows'
import { ensureThreadSignalIndex } from './lib/thread-index'
import { hashStoredFlagAddresses } from './lib/signal-flags'
import { corsDecision } from './lib/cors-policy'
import { TRUSTED_PROXIES } from './lib/client-address'
import { startBriefingEmails, stopBriefingEmails } from './lib/briefing-email'
import { startSocialPosters, stopSocialPosters } from './lib/social-posters'
import { startIndexNow, stopIndexNow } from './lib/indexnow'
import { ensureStoryTotals, startStoryTotals, stopStoryTotals } from './lib/story-totals'
import { openapiOptions } from './lib/api-docs'

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL ?? 'info',
    transport: process.env.NODE_ENV === 'development'
      ? { target: 'pino-pretty', options: { colorize: true } }
      : undefined,
  },
  // The client's address is the one nginx saw (lib/client-address.ts, plan V3e)
  trustProxy: TRUSTED_PROXIES,
})

// A failed request's answer (lib/error-reply.ts): an unexpected error says
// nothing about its internals, and is logged and sent to Sentry when set up
app.setErrorHandler((err: FastifyError, req, reply) => {
  const { status, internal, body } = errorReply(err)
  if (internal) {
    req.log.error({ err }, 'Request failed')
    captureException(err, { url: req.url, method: req.method })
  }
  return reply.status(status).send(body)
})

// Every error the API answers is one shape, whoever sent it (lib/error-body.ts, plan V3f):
// { success: false, code, error, statusCode }, with whatever else the route said
registerErrorBody(app)

// Every request turned away as too many (429) is counted by route, a day at a
// time, for /ops-status.json (lib/refusals.ts, plan D3)
app.addHook('onResponse', async (req, reply) => {
  if (reply.statusCode === 429) void countRefusal(redis, req.method, req.routeOptions?.url, new Date(), req.headers['user-agent'])
  // Use from outside: the API and MCP server used by anyone but the website (lib/outside-use.ts, Oct 22, 2026)
  void countOutsideUse(redis, req, reply.statusCode)
})

async function bootstrap() {
  // ─── SENTRY (optional, env-gated) ────────────────────────
  initSentry()

  // ─── PLUGINS ─────────────────────────────────────────────
  const isDev = process.env.NODE_ENV !== 'production'
  const allowedOrigins = isDev
    ? [
        'http://localhost:3000',
        'http://localhost:3001',
        'http://127.0.0.1:3000',
        ...(process.env.CORS_ORIGINS ?? '').split(',').filter(Boolean),
      ]
    : [
        'https://world-pulse.io',
        'https://www.world-pulse.io',
        'https://api.world-pulse.io',
        ...(process.env.CORS_ORIGINS ?? '').split(',').filter(Boolean),
      ]

  // Per request (lib/cors-policy.ts): the site's own addresses as before, the
  // public reads open to every website, and other websites answered without
  // CORS headers instead of a 500 (plan V3b)
  await app.register(cors, {
    delegator: (req, cb) => cb(null, corsDecision(req, allowedOrigins)),
  })

  // ─── SECURITY HEADERS (helmet) ────────────────────────────
  // Must be registered after CORS so helmet doesn't override CORS headers.
  await app.register(helmet, {
    // Content-Security-Policy: locked down for an API-only server.
    // The Swagger UI at /api/docs needs inline styles/scripts, so we
    // use a relaxed policy only for that prefix via the contentSecurityPolicy
    // override below; all other routes get the strict policy.
    contentSecurityPolicy: {
      directives: {
        defaultSrc:     ["'none'"],
        scriptSrc:      ["'self'"],
        styleSrc:       ["'self'"],
        imgSrc:         ["'self'", 'data:'],
        connectSrc:     ["'self'"],
        fontSrc:        ["'self'"],
        objectSrc:      ["'none'"],
        mediaSrc:       ["'none'"],
        frameSrc:       ["'none'"],
        frameAncestors: ["'none'"],
        formAction:     ["'self'"],
        baseUri:        ["'none'"],
        upgradeInsecureRequests: isDev ? null : [],
      },
    },
    // X-Frame-Options: DENY — no iframing of the API
    frameguard: { action: 'deny' },
    // X-Content-Type-Options: nosniff
    noSniff: true,
    // Referrer-Policy: strict-origin-when-cross-origin
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    // Strict-Transport-Security: 1 year + includeSubDomains (prod only)
    hsts: isDev ? false : { maxAge: 31_536_000, includeSubDomains: true, preload: true },
    // X-DNS-Prefetch-Control: off
    dnsPrefetchControl: { allow: false },
    // X-Download-Options: noopen (IE)
    ieNoOpen: true,
    // X-Permitted-Cross-Domain-Policies: none
    permittedCrossDomainPolicies: { permittedPolicies: 'none' },
    // Cross-Origin-Opener-Policy
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    // Cross-Origin-Resource-Policy
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })

  const jwtSecret = process.env.JWT_SECRET
  if (!jwtSecret && process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable is required in production')
  }
  await app.register(jwt, {
    secret: jwtSecret ?? 'dev_secret_change_in_prod',
    sign:   { expiresIn: '24h' },
  })

  // ─── CLOUDFLARE MIDDLEWARE ────────────────────────────────
  // Must be registered BEFORE rate-limit so the CF-aware key generator
  // can read req.cfClientIp and req.isBehindCloudflare reliably.
  await app.register(cloudflareMiddlewarePlugin)

  // Pro keys' own budgets (lib/api-plan.ts): before the rate limit, whose
  // hooks read what this sets
  registerApiPlans(app, redis)

  // Served even when Redis can't count a request (lib/rate-limit-options.ts)
  await app.register(rateLimit, rateLimitOptions(redis))

  // The addresses ChatGPT's connectors call from, read now and every 12 hours, for their
  // bigger allowance (lib/ai-platforms.ts; Anthropic's are fixed in the code)
  if (process.env.NODE_ENV !== 'test') {
    const stopOpenAiRefresh = startOpenAiRefresh(app.log)
    app.addHook('onClose', async () => { stopOpenAiRefresh() })
  }

  await app.register(websocket)
  await app.register(metricsPlugin)
  await app.register(requestLoggerPlugin)

  // ─── SECURITY MIDDLEWARE (Gate 6) ──────────────────────
  // Payload scanning (SQLi/XSS/path traversal), request fingerprinting,
  // and security event logging. Registered after rate-limit so rate-limited
  // requests are rejected before security scanning overhead.
  await app.register(securityPlugin)

  // ─── RAW BODY (Stripe webhook signature verification) ────
  // Must be registered before route handlers. Routes opt-in via
  // config: { rawBody: true } — only the Stripe webhook endpoint
  // needs it to call stripe.webhooks.constructEvent().
  await app.register(rawBody, {
    field:    'rawBody',   // req.rawBody
    global:   false,       // opt-in per route — avoids buffering all bodies
    encoding: 'utf8',
    runFirst: true,        // run before body parser plugins
  })

  // ─── SWAGGER / OPENAPI ───────────────────────────────────
  // What each operation needs (sign-in token, API key or nothing) comes from
  // the route's own checks, and the admin and other internal routes are left
  // out (lib/api-docs.ts, plan V3i)
  await app.register(swagger, openapiOptions())

  await app.register(swaggerUI, {
    routePrefix: '/api/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
      tryItOutEnabled: true,
      persistAuthorization: true,
    },
    staticCSP: true,
  })

  // The same description at a fixed address for agent frameworks that import
  // an OpenAPI file (plan AD9, H-0091); public routes only, as in the docs
  app.get('/openapi.json', { schema: { hide: true } }, async (_req, reply) => {
    return reply
      .header('Cache-Control', 'public, max-age=3600')
      .header('Access-Control-Allow-Origin', '*')
      .type('application/json')
      .send(app.swagger())
  })

  // ─── HEALTH ──────────────────────────────────────────────
  // Legacy shallow health check (for load-balancer pings)
  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }))
  // Enhanced per-service health check
  await app.register(registerHealthRoutes, { prefix: '/api/v1/health' })
  // Public status page endpoint
  await app.register(registerStatusRoutes, { prefix: '/api/v1/status' })

  // ─── ROUTES ──────────────────────────────────────────────
  await app.register(registerAuthRoutes,   { prefix: '/api/v1/auth' })
  await app.register(registerFeedRoutes,   { prefix: '/api/v1/feed' })
  await app.register(registerStoryRoutes,  { prefix: '/api/v1/stories' })
  // Follow a story (plan 8; Devon, Oct 21, 2026: "Yes, add it")
  await app.register(registerStoryFollowRoutes, { prefix: '/api/v1/stories' })
  await app.register(registerPostRoutes,   { prefix: '/api/v1/posts' })
  await app.register(registerSignalRoutes, { prefix: '/api/v1/signals' })
  await app.register(registerTimelineRoutes, { prefix: '/api/v1/signals' })
  await app.register(registerSearchRoutes, { prefix: '/api/v1/search' })
  await app.register(registerUserRoutes,   { prefix: '/api/v1/users' })
  await app.register(registerAlertRoutes,     { prefix: '/api/v1/alerts' })
  await app.register(registerAnalyticsRoutes,  { prefix: '/api/v1/analytics' })
  // The hosted build's engine adds its own pages under the same prefix
  // (lib/engine-loader.ts; none in the open-source edition)
  const engine = await loadEngine()
  if (engine) await app.register(async (scope) => { await engine.registerRoutes(scope) }, { prefix: '/api/v1/analytics' })
  await app.register(registerCommunityRoutes,  { prefix: '/api/v1/communities' })
  await app.register(registerPollRoutes,       { prefix: '/api/v1/polls' })
  await app.register(registerSourceRoutes,     { prefix: '/api/v1/sources' })
  await app.register(registerNotificationRoutes, { prefix: '/api/v1/notifications' })
  // Push alerts on readers' own devices, no account (Oct 31, 2026)
  await app.register(registerPushRoutes,         { prefix: '/api/v1/push' })
  await app.register(registerUploadRoutes,       { prefix: '/api/v1/uploads' })
  await app.register(registerAdminRoutes,        { prefix: '/api/v1/admin' })
  await app.register(registerDeveloperRoutes,    { prefix: '/api/v1/developer/keys' })
  await app.register(registerEmbedRoutes,        { prefix: '/api/v1/embed' })
  await app.register(registerStixRoutes,         { prefix: '/api/v1/stix' })
  await app.register(registerPublicRoutes,       { prefix: '/api/v1/public' })
  await app.register(registerPublicInsightRoutes, { prefix: '/api/v1/public' })
  await app.register(registerBriefingRoutes,        { prefix: '/api/v1/briefings' })
  await app.register(registerBriefingDailyRoutes,   { prefix: '/api/v1/briefing' })
  await app.register(registerCountryRoutes,     { prefix: '/api/v1/countries' })
  // Under-reported crises: UNHCR's displaced people against the outlets covering them (lib/coverage-gap.ts)
  await app.register(registerCoverageGapRoutes, { prefix: '/api/v1/coverage-gap' })
  await app.register(registerBreakingRoutes,    { prefix: '/api/v1/breaking' })
  await app.register(registerTradeRoutes,       { prefix: '/api/v1/trade' })
  await app.register(registerCommodityRoutes,   { prefix: '/api/v1/commodities' })
  await app.register(registerEconomyRoutes,     { prefix: '/api/v1/economy' })
  await app.register(registerCameraRoutes,      { prefix: '/api/v1/cameras' })
  await app.register(registerAircraftRoutes,    { prefix: '/api/v1/aircraft' })
  await app.register(registerPatentRoutes,      { prefix: '/api/v1/patents' })
  await app.register(registerMaritimeRoutes,    { prefix: '/api/v1/maritime' })
  await app.register(registerShippingNewsRoutes, { prefix: '/api/v1/maritime' })
  await app.register(registerFactCheckRoutes,   { prefix: '/api/v1/fact-checks' })
  await app.register(registerThreatsRoutes,     { prefix: '/api/v1/threats' })
  await app.register(registerJammingRoutes,       { prefix: '/api/v1/jamming' })
  await app.register(registerHazardsRoutes,       { prefix: '/api/v1/hazards' })
  await app.register(registerOutagesRoutes,       { prefix: '/api/v1/outages' })
  await app.register(registerThreadRoutes,       { prefix: '/api/v1/threads' })
  await app.register(registerEntityRoutes,      { prefix: '/api/v1/entities' })
  await app.register(knowledgeGraphRoutes,      { prefix: '/api/v1/knowledge-graph' })
  await app.register(registerAdminKafkaRoutes,   { prefix: '/api/v1/admin' })
  await app.register(registerSlopRoutes,         { prefix: '/api/v1/slop' })
  await app.register(registerRssRoutes,          { prefix: '/api/v1/rss' })
  await app.register(registerBundleRoutes,       { prefix: '/api/v1/bundles' })
  await app.register(registerSourcePacksRoutes,     { prefix: '/api/v1/source-packs' })
  await app.register(registerBiasCorrectionsRoutes, { prefix: '/api/v1' })
  await app.register(registerPersonalizationRoutes, { prefix: '/api/v1/me' })
  await app.register(registerDisputeRoutes, { prefix: '/api/v1' })

  // ─── BILLING (Stripe Pro tier) ────────────────────────────
  // @fastify/raw-body is registered globally (global: false, per-route opt-in)
  // near the top of bootstrap(). The webhook route uses config: { rawBody: true }
  // to capture rawBody for stripe.webhooks.constructEvent() signature verification.
  await app.register(registerBillingRoutes, { prefix: '/api/v1/billing' })

  // ─── DIGEST (weekly/daily email newsletter) ───────────────
  await app.register(registerDigestRoutes,      { prefix: '/api/v1/digest' })
  await app.register(registerAdminDigestRoutes, { prefix: '/api/v1/admin' })

  // ─── FINANCE INTELLIGENCE ─────────────────────────────────
  await app.register(registerFinanceRoutes, { prefix: '/api/v1/finance' })

  // ─── SANCTIONS & WATCHLIST INTELLIGENCE ──────────────────
  await app.register(registerSanctionsRoutes, { prefix: '/api/v1/sanctions' })

  // ─── SPACE WEATHER INTELLIGENCE ──────────────────────────
  await app.register(registerSpaceWeatherRoutes, { prefix: '/api/v1/space-weather' })

  // ─── CYBER THREAT INTELLIGENCE ───────────────────────────
  await app.register(registerCyberRoutes,        { prefix: '/api/v1/cyber' })
  await app.register(registerPolymarketRoutes,   { prefix: '/api/v1/polymarket' })
  await app.register(registerAIInfrastructureRoutes, { prefix: '/api/v1/ai-infrastructure' })
  await app.register(registerWindRoutes)
  await app.register(underseaCablesPlugin,            { prefix: '/api/v1/undersea-cables' })
  await app.register(governancePlugin,                { prefix: '/api/v1/governance' })
  await app.register(foodSecurityPlugin,             { prefix: '/api/v1/food-security' })
  await app.register(digitalRightsPlugin,            { prefix: '/api/v1/digital-rights' })
  await app.register(waterSecurityPlugin,            { prefix: '/api/v1/water-security' })
  await app.register(laborRightsPlugin,              { prefix: '/api/v1/labor-rights' })
  await app.register(registerMapOgRoutes,             { prefix: '/api/v1/map' })
  await app.register(registerMapTopicRoutes,          { prefix: '/api/v1/map' })
  await app.register(registerEarthFeedRoutes,         { prefix: '/api/v1/map' })
  await app.register(registerSatelliteMapRoute,       { prefix: '/api/v1/map' })
  await app.register(registerSeaFeedRoutes,           { prefix: '/api/v1/map' })
  await app.register(registerMapSatelliteRoutes,      { prefix: '/api/v1/map' })
  // "Pro coming soon": the waitlist (Devon, Oct 21, 2026: "Waitlist now, price later")
  await app.register(registerProWaitlistRoutes,       { prefix: '/api/v1/pro' })
  await app.register(registerClaimsRoutes,            { prefix: '/api/v1/claims' })

  // ─── PULSE AI PUBLISHER ──────────────────────────────────
  await app.register(registerPulseRoutes,             { prefix: '/api/v1/pulse' })
  // WorldPulse for AI assistants: an MCP server (routes/mcp.ts, plan 15)
  await app.register(registerMcpRoutes,               { prefix: '/mcp' })
  // How often AI apps call those tools, in public (Nov 11, 2026)
  await app.register(registerAiToolsUseRoute,         { prefix: '/api/v1/public/ai-tools' })
  // what was sent to IndexNow and what it answered (Dec 12, 2026; lib/indexnow-reports.ts)
  await app.register(registerIndexNowRoutes,          { prefix: '/api/v1/public/indexnow' })

  // ─── GRAPHQL ─────────────────────────────────────────────
  await registerGraphQL(app)

  // ─── WEBSOCKET ───────────────────────────────────────────
  await app.register(registerWSHandler)
  // Start Redis pub/sub subscriber so scraper-published signals are broadcast
  // to WebSocket clients and indexed in Meilisearch in real time.
  startRedisSubscriber().catch(err => {
    logger.warn({ err }, 'Redis pub/sub subscriber failed to start (non-fatal)')
  })

  // ─── THE DEPLOY'S BRIDGE COPY (Dec 16, 2026) ─────────────
  // While wp_api is recreated, a bridge copy from the new image (scripts/api-swap.sh, started with
  // API_BACKGROUND=off) answers the API's requests for a minute or two. It runs none of the background work
  // below, which wp_api runs, so nothing runs twice; the tables the routes need are made in both (only if missing).
  const background = runsBackgroundJobs()
  if (!background) logger.info('API_BACKGROUND=off: answering requests only; the background work runs in wp_api')

  // ─── SEARCH INDEX SETUP + BACKFILL ───────────────────────
  // 1. Ensure index settings are configured.
  // 2. Backfill signals, posts, and users if any index is empty
  //    (covers cold-start and first-deploy scenarios).
  if (background) {
    setupSearchIndexes()
      .then(() => runStartupBackfill())
      .then(() => syncRecentSignalsOnStartup())
      // once: the verified reports a cut-short backfill never sent (Oct 22, 2026: Apr 7 – May 20)
      .then(() => catchUpVerifiedSignals())
      .catch(err => {
        logger.warn({ err }, 'Meilisearch index setup/backfill failed — search may degrade gracefully')
      })
    // Reports whose status changed after they were indexed (lib/search-reindex.ts)
    startReindexDrain()
  }

  // ─── CLICKHOUSE INIT ─────────────────────────────────────
  initClickHouse().catch(err => {
    logger.warn({ err }, 'ClickHouse init failed — search analytics will be silently skipped')
  })

  // ─── SEARCH KAFKA PRODUCER + CONSUMER ────────────────────
  // Both are non-fatal — routes fall back to direct Meilisearch calls.
  connectSearchProducer().catch(err => {
    logger.warn({ err }, 'Search producer failed to connect')
  })
  if (background) {
    startSearchConsumer().catch(err => {
      logger.warn({ err }, 'Search consumer failed to start')
    })
  }

  // ─── ALERT DISPATCHER ────────────────────────────────────
  if (background) {
    // Non-fatal — starts 60s polling loop for Telegram/Discord alerts.
    startDispatcher()
    // Daily alert digests (plan K6): once a day after 7 AM New York time
    startAlertDigests()
    // saved alerts against every new report, and on verification (plan 10)
    startAlertScan()
  }
  // push alerts on readers' devices: the table at every start, then the minute look (Oct 31, 2026)
  ensurePushTable()
    .then(ok => { if (ok && background) startPushScan() })
    .catch(err => logger.warn({ err }, 'Push alerts failed to start'))

  if (background) {
    // ─── PULSE AI PUBLISHER SCHEDULER ──────────────────────
    // Gated by PULSE_ENABLED=true — runs flash brief checks (5m)
    // and daily briefing (7am ET).
    startPulseScheduler()

    // ─── STORY SUMMARIES (Oct 19, 2026) ────────────────────
    // Written in the background for verified stories, never because a page was
    // opened (bots spent the day's AI allowance by reading pages)
    startSummaryPass()

    // ─── WORLDPULSE WEEK (plan G11) ─────────────────────────
    // The week under way and the last 4 finished weeks made ahead of visitors:
    // a finished week takes up to a minute to make
    startWeekWarmer()
    // The coverage gap's last 7 days and its last 4 finished weeks, made the same way
    startCoverageGapWarmer()
    // The World Map's first load (Dec 1, 2026): made ahead of visitors, so a quiet hour never leaves the next
    // visitor's map waiting on its query
    startWorldMapWarmer()
    // The slowest AI tools' default answers kept from going cold (Nov 22, 2026)
    if (process.env.NODE_ENV !== 'test') {
      const stopToolWarmer = startToolAnswerWarmer(app.log)
      app.addHook('onClose', async () => { stopToolWarmer() })
    }
  }

  // ─── EMAIL BRIEFING (plan G4) ─────────────────────────────
  // Creates the subscribers table if missing (Devon approved, Oct 11, 2026),
  // then checks every minute whether the 7 AM briefing is due. Sends nothing
  // without RESEND_API_KEY.
  ensureSubscribersTable()
    .then(ok => { if (ok && background) startBriefingEmails() })
    .catch(err => logger.warn({ err }, 'Email briefing failed to start'))

  if (background) {
    // Telegram and Bluesky posts (plan G10): off until their keys are on the server. Bluesky's ask the API itself for
    // a story's toll and outlets (Dec 19, 2026)
    startSocialPosters(app)

    // IndexNow (Dec 7, 2026): new story pages go to Bing and the other IndexNow engines within 10 minutes; production only
    startIndexNow()
  }

  // Running story totals (Dec 8, 2026; lib/story-totals.ts): the stories a report's change touches are noted, and
  // counted every minute into story_totals; GET /stories/outlets compares its live counts with them, side by side.
  // Set up and counted in wp_api only: the deploy's bridge copy (API_BACKGROUND=off) only compares
  if (background) {
    ensureStoryTotals()
      .then(ok => { if (ok) startStoryTotals() })
      .catch(err => logger.warn({ err }, 'Running story totals failed to start'))
  }

  // The Pro waitlist's table (plan 13; Devon, Oct 21, 2026: "Waitlist now, price later")
  ensureWaitlistTable().catch(err => logger.warn({ err }, 'Pro waitlist failed to start'))
  // Follow a story's table (plan 8; Devon, Oct 21, 2026: "Yes, add it")
  ensureStoryFollowsTable().catch(err => logger.warn({ err }, 'Story follows failed to start'))
  // readers' reports of posts and communities (plan C6; Devon, Oct 21, 2026: "Yes, add the table")
  ensureContentReportsTable().catch(err => logger.warn({ err }, 'Content reports failed to start'))

  // (ENTITY PAGES: the index on each entity's list of reports, built here from Oct 20, 2026, is no longer built: the
  // pages read the links table, entity_signals, and the scraper drops the old index once that table is complete,
  // Dec 2, 2026: apps/scraper/src/pipeline/entity-links.ts. Built here, it would be filed again at every mention.)
  // ─── STORY THREADS: an index on the reports linked into threads (Nov 15, 2026: the table was read end to
  // end 3.8 million times, the database's main load); built once, in the background; later starts do nothing
  if (background) {
    ensureThreadSignalIndex()
      .then(r => { if (r !== 'ready') logger.info({ result: r }, 'Thread report index') })
      .catch(() => {})

    // Readers' flags stored before H-0020 kept the visitor's address readable
    // (base64): each becomes a keyed hash; later starts find nothing to do
    hashStoredFlagAddresses()
      .then(n => { if (n > 0) logger.info({ rows: n }, 'Flag addresses hashed') })
      .catch(() => {})
  }

  // ─── GRACEFUL SHUTDOWN ────────────────────────────────────
  const shutdown = async () => {
    stopPulseScheduler()
    stopSummaryPass()
    stopWeekWarmer()
    stopCoverageGapWarmer()
    stopWorldMapWarmer()
    stopBriefingEmails()
    stopSocialPosters()
    stopIndexNow()
    stopStoryTotals()
    stopDispatcher()
    stopAlertDigests()
    stopAlertScan()
    stopPushScan()
    await Promise.allSettled([
      stopSearchConsumer(),
      disconnectSearchProducer(),
      flushSentry(2000),
      app.close(),
    ])
    process.exit(0)
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT',  shutdown)

  // ─── START ───────────────────────────────────────────────
  const port = Number(process.env.PORT ?? 3001)
  await app.listen({ port, host: '0.0.0.0' })
  logger.info(`WorldPulse API running on port ${port}`)
}

bootstrap().catch((err) => {
  logger.error(err, 'Fatal startup error')
  process.exit(1)
})
