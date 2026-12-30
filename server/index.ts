import path from 'node:path'
import express from 'express'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import cookieParser from 'cookie-parser'
import { csrfProtection } from './middleware/csrf.js'
import { openAppDb } from './lib/db.js'
import { cleanupExpiredSessions } from './lib/sessions.js'
import { installSessionMiddleware } from './middleware/session.js'
import { ReleaseDownloadService } from './lib/release-download-service.js'
import { onRebuildComplete } from './lib/media-convert.js'
import { createReleaseRouter } from './routes/releases.js'
import { createDownloadRouter } from './routes/download.js'
import { createAuthRouter } from './routes/auth.js'
import { createAdminRouter } from './routes/admin/index.js'
import { createOrdersRouter } from './routes/orders.js'
import { createOrderHub } from './lib/order-hub.js'
import { createConfigRouter, initConfigDb } from './routes/config.js'
import { initGrantsDb } from './lib/grants.js'
import { createShippingRouter } from './routes/shipping.js'
import { createYooKassaRouter } from './routes/payments-yookassa.js'
import { createGalleryRouter } from './routes/gallery.js'
import { createVideoRouter } from './routes/video.js'
import { createStorageRouter } from './routes/storage.js'
import { createRadioRouter } from './routes/radio.js'
import { initRadioStats } from './lib/radio-stats.js'
import { ensureRadioAssets } from './lib/radio-programming.js'
import { createStreamRouter } from './routes/stream.js'
import { createSocialRouter } from './routes/social.js'
import { createHomeRouter } from './routes/home.js'
import { createNowPlayingRouter } from './routes/nowplaying.js'
import { trackActiveNode } from './lib/active-nodes.js'
import { createContentRouter } from './routes/content.js'
import { createContentStore } from './lib/content-store.js'
import { createProjectStore } from './lib/project-store.js'
import { createGameStatusService } from './lib/game-status.js'
import { createProjectsRouter } from './routes/projects.js'
import { buildPageMeta, injectMetaIntoHtml, projectSlugFromPath } from '../shared/page-meta.js'
import type { Response } from 'express'
import { createCommentsRouter } from './routes/comments.js'
import { createSpecialRouter } from './routes/special.js'
import { createartistrouter } from './routes/artists.js'
import { createsubmissionsrouter } from './routes/submissions.js'
import { createsupportrouter } from './routes/support.js'
import { publishscheduledsubmissions } from './routes/admin/submissions.js'
import { requireFeature, initFeatureToggle } from './middleware/feature-toggle.js'
import { markdownAgentMiddleware } from './middleware/markdown-agent.js'
import { initBotAuth } from './lib/bot-auth.js'
import { createWellKnownRouter } from './routes/well-known.js'
import { createIcepeakRouter } from './routes/icepeak.js'
import { createUnreleasesRouter } from './routes/unreleases.js'
import { createPaymentMiddleware } from './lib/payment-x402.js'
import { generateOpenApi } from './lib/openapi.js'
import { readdir, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'

const ROOT = process.cwd()
const DIST_DIR = path.join(ROOT, 'dist')
const PUBLIC_DIR = path.join(ROOT, 'public')
const MANIFEST_PATH = path.join(ROOT, 'src', 'generated', 'release-manifest.json')
const ANALOGUE_MANIFEST_PATH = path.join(ROOT, 'src', 'generated', 'analogue-manifest.json')
const EXETHYL_MANIFEST_PATH = path.join(ROOT, 'src', 'generated', 'exethyl-manifest.json')
const UNRELEASES_MANIFEST_PATH = path.join(ROOT, 'src', 'generated', 'unreleases-manifest.json')
// Admin-edited content lives on the persistent /data volume (next to SQLite),
// seeded from the MDX files baked into the image. DEFAULTS for local dev keep
// it beside the generated database when DB_PATH is unset.
const DB_PATH_RESOLVED = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(ROOT, 'server', 'generated', 'app.db')
const DATA_ROOT = process.env.DATA_ROOT
  ? path.resolve(process.env.DATA_ROOT)
  : process.env.DB_PATH
    ? path.dirname(path.dirname(DB_PATH_RESOLVED))
    : path.join(ROOT, 'server', 'generated')
const CONTENT_DATA_ROOT = process.env.CONTENT_DATA_ROOT
  ? path.resolve(process.env.CONTENT_DATA_ROOT)
  : path.join(DATA_ROOT, 'content')
const CONTENT_SEED_ROOT = process.env.CONTENT_SEED_ROOT
  ? path.resolve(process.env.CONTENT_SEED_ROOT)
  : path.join(ROOT, 'content')
const contentStore = createContentStore({ seedRoot: CONTENT_SEED_ROOT, dataRoot: CONTENT_DATA_ROOT })
const projectStore = createProjectStore({ seedRoot: CONTENT_SEED_ROOT, dataRoot: CONTENT_DATA_ROOT })
const gameStatusService = createGameStatusService()
const APP_ORIGIN_URL = process.env.APP_ORIGIN || 'https://d7tun6.neome.uk'
const SITE_HOST = new URL(APP_ORIGIN_URL).hostname

// NOMAD_PORT_http is the port the allocation actually got, so it wins over
// anything baked into the environment file.
const port = Number(process.env.NOMAD_PORT_http || process.env.WEB_PORT || process.env.PORT || 3001)
const host = process.env.HOSTNAME || '127.0.0.1'

// Clean up stale radio temp dirs from previous ffmpeg runs
readdir(PUBLIC_DIR + '/media').then((entries) => {
  for (const e of entries) {
    if (e.startsWith('radio.tmp-')) rm(path.join(PUBLIC_DIR + '/media', e), { recursive: true, force: true }).catch(() => {})
  }
}).catch(() => {})

const { db } = openAppDb({ rootDir: ROOT })
cleanupExpiredSessions(db)
initConfigDb(db)
initGrantsDb(db)
initFeatureToggle(db)
initRadioStats(db)
const botAuthKey = process.env.BOT_AUTH_PRIVATE_KEY
if (botAuthKey) initBotAuth(botAuthKey)

const app = express()
app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal'])
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
      connectSrc: ["'self'", 'https://api.yookassa.app'],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
}))
app.use(['/icepeak', '/api/projects/icepeak'], (_req, res, next) => {
  res.set('Cross-Origin-Embedder-Policy', 'require-corp')
  next()
})
app.use(cookieParser())
app.use(express.json({ limit: '50mb' }))
app.use(express.urlencoded({ extended: false, limit: '50mb' }))
app.use(installSessionMiddleware({ db }))
app.use(rateLimit({ windowMs: 60_000, limit: 3000, standardHeaders: 'draft-8', legacyHeaders: false }))
app.use('/api', rateLimit({ windowMs: 60_000, limit: 900, standardHeaders: 'draft-8', legacyHeaders: false }))
app.use('/api/auth', rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }))
app.use('/api', csrfProtection())

// Sliding-window visitor count for the homepage system panel.
app.use((req, _res, next) => {
  const ua = req.headers['user-agent'] || ''
  trackActiveNode(`${req.ip || req.socket.remoteAddress || 'unknown'}::${ua}`)
  next()
})

const x402Middleware = createPaymentMiddleware()
if (x402Middleware) app.use(x402Middleware)

const releaseService = new ReleaseDownloadService({ root: ROOT, manifestPath: MANIFEST_PATH })
await releaseService.bootstrap()
// Keep the in-memory release map in sync with manifest rebuilds so newly
// created/edited/deleted releases are immediately downloadable.
onRebuildComplete(() => releaseService.reloadManifest())
const analogueService = new ReleaseDownloadService({
  root: ROOT,
  manifestPath: ANALOGUE_MANIFEST_PATH,
  mediaRelDir: 'analogue',
})
await analogueService.bootstrap()
onRebuildComplete(() => analogueService.reloadManifest())
const exethylService = new ReleaseDownloadService({
  root: ROOT,
  manifestPath: EXETHYL_MANIFEST_PATH,
  mediaRelDir: 'exethyl',
})
await exethylService.bootstrap()
onRebuildComplete(() => exethylService.reloadManifest())
const unreleasesService = new ReleaseDownloadService({
  root: ROOT,
  manifestPath: UNRELEASES_MANIFEST_PATH,
  mediaRelDir: 'unreleases',
})
await unreleasesService.bootstrap()
onRebuildComplete(() => unreleasesService.reloadManifest())
const orderHub = createOrderHub()

app.use('/api/releases', createReleaseRouter({ db }))
app.use('/api/releases', createDownloadRouter(releaseService))
app.use('/api/analogue/releases', createReleaseRouter({ db, manifestPath: ANALOGUE_MANIFEST_PATH }))
app.use('/api/analogue/releases', createDownloadRouter(analogueService))
app.use('/api/exethyl/releases', createReleaseRouter({ db, manifestPath: EXETHYL_MANIFEST_PATH }))
app.use('/api/exethyl/releases', createDownloadRouter(exethylService))
app.use('/api/unreleases/releases', createReleaseRouter({ db, manifestPath: UNRELEASES_MANIFEST_PATH }))
app.use('/api/unreleases/releases', createDownloadRouter(unreleasesService))
app.use('/api/auth', createAuthRouter({ db }))
app.use(
  '/api/admin',
  createAdminRouter({
    db,
    manifestPath: MANIFEST_PATH,
    releaseService,
    analogueService,
    exethylService,
    unreleasesService,
    analogueManifestPath: ANALOGUE_MANIFEST_PATH,
    exethylManifestPath: EXETHYL_MANIFEST_PATH,
    unreleasesManifestPath: UNRELEASES_MANIFEST_PATH,
    contentStore,
    projectStore,
  }),
)
app.use('/api/orders', requireFeature('orders'), createOrdersRouter({ db, hub: orderHub }))
app.use('/api/config', createConfigRouter())
app.get('/api/shop/manifest', (_req, res) => {
  try {
    res.set('Cache-Control', 'no-store').type('application/json')
    res.send(readFileSync(path.join(ROOT, 'src', 'generated', 'shop-manifest.json'), 'utf-8'))
  } catch {
    res.status(404).json({ error: 'shop manifest unavailable' })
  }
})
app.use('/api/shipping', requireFeature('shop'), createShippingRouter())
app.use('/api/payments/yookassa', requireFeature('shop'), createYooKassaRouter({ db, hub: orderHub }))
app.use('/api/gallery', requireFeature('gallery'), createGalleryRouter({ db }))
app.use('/api/video', requireFeature('video'), createVideoRouter({ db }))
app.use('/api/storage', createStorageRouter())
// Keep the persisted cycle playlist and schedule on disk across restarts. The
// scheduler resumes the running cycle when it still covers the current time;
// deleting the playlist here made every deploy or reboot rebuild a fresh cycle
// and interrupted playback and metadata.
// Build the station's SAM idents, night beds, placeholder and SSTV cards before
// the scheduler takes its first snapshot so the opening cycle already has all
// generative assets.
await ensureRadioAssets(ROOT, db).catch((err) => console.error('radio: initial asset build failed', err))
app.use('/api/radio', requireFeature('radio'), createRadioRouter({ manifestPath: MANIFEST_PATH, db }))
app.use('/api/home', createHomeRouter())
app.use('/api/nowplaying', createNowPlayingRouter())
app.use(
  '/api',
  createStreamRouter(
    { music: MANIFEST_PATH, analogue: ANALOGUE_MANIFEST_PATH, exethyl: EXETHYL_MANIFEST_PATH, unreleases: UNRELEASES_MANIFEST_PATH },
    PUBLIC_DIR,
  ),
)
app.use('/api/social', createSocialRouter({ db }))
app.use('/api/content', createContentRouter({ store: contentStore }))
app.use('/api/comments', createCommentsRouter({ db }))
app.use('/api/special', createSpecialRouter({ db }))
app.use('/api/artists', createartistrouter({ db }))
app.use('/api/submissions', createsubmissionsrouter({ db }))
app.use('/api/support', createsupportrouter({ db }))
app.use('/api/projects/icepeak', createIcepeakRouter({ root: ROOT }))
app.use('/api/projects', createProjectsRouter({ store: projectStore, statusService: gameStatusService }))
app.use('/api/unreleases', createUnreleasesRouter({ root: ROOT }))

// ── web bot auth ──
app.use('/.well-known', createWellKnownRouter())

// ── MPP payment discovery ──
app.get('/openapi.json', (_req, res) => {
  const base = APP_ORIGIN_URL.replace(/\/+$/, '')
  res.set('Content-Type', 'application/json')
  res.set('Cache-Control', 'max-age=300')
  res.set('Access-Control-Allow-Origin', '*')
  res.set('Access-Control-Allow-Methods', 'GET')
  res.set('Access-Control-Allow-Headers', 'Content-Type')
  res.json(generateOpenApi(base))
})

// ── auth.md for agent registration ──
const BT = '`'
app.get('/auth.md', (_req, res) => {
  const base = APP_ORIGIN_URL.replace(/\/+$/, '')
  const md = '# auth.md\n' +
'\n' +
'You are an agent. This service supports **agentic registration** for D7TUN6 - a personal artist and music platform.\n' +
'\n' +
'Base URL: ' + base + '\n' +
'\n' +
'## Discovery\n' +
'\n' +
'Fetch the Protected Resource Metadata:\n' +
'\n' +
'```http\n' +
'GET /.well-known/oauth-protected-resource\n' +
'```\n' +
'\n' +
'Then fetch the Authorization Server metadata from the ' + BT + 'authorization_servers' + BT + ' URL:\n' +
'\n' +
'```http\n' +
'GET /.well-known/oauth-authorization-server\n' +
'```\n' +
'\n' +
'## Supported methods\n' +
'\n' +
'### service_auth (verified email)\n' +
'\n' +
"Register with the user's email address. A claim ceremony binds the agent to the user's authenticated session.\n" +
'\n' +
'```http\n' +
'POST /api/auth/register\n' +
'Content-Type: application/json\n' +
'\n' +
'{\n' +
'  "type": "service_auth",\n' +
'  "login_hint": "user@example.com"\n' +
'}\n' +
'```\n' +
'\n' +
'The response includes a ' + BT + 'claim' + BT + ' block with a ' + BT + 'user_code' + BT + ' and ' + BT + 'verification_uri' + BT + '. Surface these to the user - they sign in, enter the code, and the agent receives an access token.\n' +
'\n' +
'### anonymous\n' +
'\n' +
'Register without a user identity. Later claim the registration to unlock post-claim scopes.\n' +
'\n' +
'```http\n' +
'POST /api/auth/register\n' +
'Content-Type: application/json\n' +
'\n' +
'{ "type": "anonymous" }\n' +
'```\n' +
'\n' +
'## Claim ceremony\n' +
'\n' +
'After registration with ' + BT + 'service_auth' + BT + ' or when claiming an anonymous registration:\n' +
'\n' +
'```http\n' +
'POST /agent/identity/claim\n' +
'Content-Type: application/json\n' +
'\n' +
'{\n' +
'  "claim_token": "clm_...",\n' +
'  "email": "user@example.com"\n' +
'}\n' +
'```\n' +
'\n' +
'The user opens ' + BT + 'verification_uri' + BT + ', signs in, and enters the ' + BT + 'user_code' + BT + '. Poll the token endpoint until the ceremony completes.\n' +
'\n' +
'## Token exchange\n' +
'\n' +
'Exchange the service-signed identity assertion for an access token:\n' +
'\n' +
'```http\n' +
'POST /api/auth/login\n' +
'Content-Type: application/x-www-form-urlencoded\n' +
'\n' +
'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer\n' +
'&assertion=<identity_assertion>\n' +
'```\n' +
'\n' +
'## Use the access token\n' +
'\n' +
'```http\n' +
'GET /api/resource\n' +
'Authorization: Bearer <access_token>\n' +
'```\n' +
'\n' +
'## Revocation\n' +
'\n' +
'Revoke an access token:\n' +
'\n' +
'```http\n' +
'POST /api/auth/logout\n' +
'Content-Type: application/x-www-form-urlencoded\n' +
'\n' +
'token=<access_token>\n' +
'&token_type_hint=access_token\n' +
'```\n'
  res.set('Content-Type', 'text/markdown; charset=utf-8')
  res.set('Vary', 'Accept')
  res.send(md)
})

// ── markdown for agents ──
// Intercept before static files to capture HTML responses for markdown conversion
app.use(markdownAgentMiddleware(DIST_DIR))

const FAR_FUTURE_CACHE = { maxAge: 365 * 24 * 60 * 60 * 1000, immutable: true }
app.use('/media', express.static(PUBLIC_DIR + '/media', { ...FAR_FUTURE_CACHE, index: false }))
app.use('/assets', express.static(DIST_DIR + '/assets', { ...FAR_FUTURE_CACHE, index: false }))
app.use(express.static(PUBLIC_DIR, { index: false }))
app.use(express.static(DIST_DIR, { index: false }))

// Prerendered pages (dist/prerendered + manifest, built by scripts/prerender.ts).
// Routes absent from the manifest fall through to the SPA shell below.
const PRERENDERED_DIR = path.join(DIST_DIR, 'prerendered')
const prerenderedPages: Record<string, string> = (() => {
  try {
    return JSON.parse(readFileSync(path.join(DIST_DIR, 'prerendered-manifest.json'), 'utf-8')) as Record<
      string,
      string
    >
  } catch {
    return {}
  }
})()

const APP_ORIGIN = APP_ORIGIN_URL.replace(/\/+$/, '')

function sendHtmlWithMeta(res: Response, filePath: string, pathname: string) {
  try {
    const template = readFileSync(filePath, 'utf8')
    const slug = projectSlugFromPath(pathname)
    const project = slug ? projectStore.getProject(slug) : null
    const meta = buildPageMeta({ pathname, origin: APP_ORIGIN, project })
    res.type('html').send(injectMetaIntoHtml(template, meta))
  } catch {
    res.sendFile(filePath)
  }
}

app.get('/{*path}', (req, res) => {
  const url = `https://${SITE_HOST}${req.path}`
  const links = [
    '</api/content/manifest>; rel="api-catalog"',
    '</api/config>; rel="describedby"',
    `<https://${SITE_HOST}/api/content/manifest>; rel="api-catalog"`,
    `<${url}>; rel="canonical"`,
    '</media/background/bg.avif?v=20260826-1>; rel="preload"; as="image"; fetchpriority="high"',
    '</media/fonts/BigBlueTermPlusNerdFont-Regular.woff2?v=20260425-1>; rel="preload"; as="font"; crossorigin',
  ]
  if (req.accepts('text/markdown')) {
    links.push(`<https://${SITE_HOST}${req.path}>; rel="alternate"; type="text/markdown"`)
  }
  res.set('Link', links.join(', '))
  res.set('Vary', 'Accept')
  const prerendered = prerenderedPages[req.path]
  if (prerendered) {
    res.set('Cache-Control', 'public, max-age=300')
    sendHtmlWithMeta(res, path.join(PRERENDERED_DIR, prerendered), req.path)
    return
  }
  sendHtmlWithMeta(res, path.join(DIST_DIR, 'index.html'), req.path)
})
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }))
const errorHandler: express.ErrorRequestHandler = (err, _req, res, _next) => {
  console.error('Express error:', err)
  res.status(500).json({ error: err instanceof Error ? err.message : 'Internal Server Error' })
}
app.use(errorHandler)

const server = app.listen(port, host, () => {
    console.log(`${process.env.SITE_NAME || process.env.VITE_SITE_TITLE || 'd7tun6-site'} api listening on http://${host}:${port}`)
})

// periodic check for scheduled submissions (every 60s)
setInterval(() => publishscheduledsubmissions(db), 60_000).unref()


process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err)
  process.exit(1)
})

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason)
})

process.on('SIGTERM', () => {
  server.close(() => process.exit(0))
})

process.on('SIGINT', () => {
  server.close(() => process.exit(0))
})
