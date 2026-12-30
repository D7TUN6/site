import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { requireAdmin } from '../../middleware/require-auth.js'
import { getOptionalEnv } from '../../lib/config.js'
import type { ReleaseDownloadService } from '../../lib/release-download-service.js'
import { createAdminAuthRouter } from './auth.js'
import { createAdminOrdersRouter } from './orders.js'
import { createAdminReleasesRouter } from './releases.js'
import { createAdminFlatUnreleasesRouter } from './unreleases.js'
import { createPermissionsRouter } from './permissions.js'
import { requireSection } from '../../lib/grants.js'
import path from 'node:path'
import { ROOT } from './shared.js'
import { createAdminShopRouter } from './shop.js'
import { createAdminGalleryRouter } from './gallery.js'
import { createAdminVideoRouter } from './video.js'
import { createAdminRadioRouter } from './radio.js'
import { createAdminSiteConfigRouter, getFeatureFlags } from './site-config.js'
import { createAdminBannersRouter } from './banners.js'
import { createAdminUsersRouter } from './users.js'
import { createAdminContentRouter } from './content.js'
import { createAdminProjectsRouter } from './projects.js'
import { createadminsubmissionsrouter } from './submissions.js'
import { createadminsupportrouter } from './support.js'
import { createadminartistsrouter } from './artists.js'
import { getSpecialData, saveSpecialData } from '../../lib/special-content.js'
import { broadcastSpecial } from '../../lib/special-events.js'
import type { ContentStore } from '../../lib/content-store.js'
import type { ProjectStore } from '../../lib/project-store.js'

export function createAdminRouter({
  db,
  manifestPath,
  releaseService,
  analogueService,
  exethylService,
  unreleasesService,
  analogueManifestPath,
  exethylManifestPath,
  unreleasesManifestPath,
  contentStore,
  projectStore,
}: {
  db: DatabaseSync
  manifestPath: string
  releaseService: ReleaseDownloadService
  analogueService?: ReleaseDownloadService
  exethylService?: ReleaseDownloadService
  unreleasesService?: ReleaseDownloadService
  analogueManifestPath?: string
  exethylManifestPath?: string
  unreleasesManifestPath?: string
  contentStore?: ContentStore
  projectStore?: ProjectStore
}) {
  const router = express.Router()

  console.error('ADMIN ROUTER INITIALIZED')

  router.use('/', createAdminAuthRouter({ db })); router.use('/auth', createAdminAuthRouter({ db }))
  router.use('/orders', createAdminOrdersRouter({ db }))
  router.use(
    '/releases',
    createAdminReleasesRouter({
      releaseService,
      root: path.join(ROOT, 'public', 'media', 'music'),
      manifestPath,
    }),
  )
  if (analogueService && analogueManifestPath) {
    router.use(
      '/analogue/releases',
      createAdminReleasesRouter({
        releaseService: analogueService,
        root: path.join(ROOT, 'public', 'media', 'analogue'),
        manifestPath: analogueManifestPath,
        mediaRelDir: 'analogue',
        guard: requireSection(db, 'analogue'),
        generateEnv: {
          MUSIC_ROOT: path.join(ROOT, 'public', 'media', 'analogue'),
          RELEASE_MANIFEST_OUT: analogueManifestPath,
        },
      }),
    )
  }
  if (exethylService && exethylManifestPath) {
    router.use(
      '/exethyl/releases',
      createAdminReleasesRouter({
        releaseService: exethylService,
        root: path.join(ROOT, 'public', 'media', 'exethyl'),
        manifestPath: exethylManifestPath,
        mediaRelDir: 'exethyl',
        guard: requireSection(db, 'exethyl'),
        generateEnv: {
          MUSIC_ROOT: path.join(ROOT, 'public', 'media', 'exethyl'),
          RELEASE_MANIFEST_OUT: exethylManifestPath,
        },
      }),
    )
  }
  if (unreleasesService && unreleasesManifestPath) {
    router.use(
      '/unreleases/releases',
      createAdminFlatUnreleasesRouter({
        releaseService: unreleasesService,
        root: path.join(ROOT, 'public', 'media', 'unreleases'),
        manifestPath: unreleasesManifestPath,
        generateEnv: {
          MUSIC_ROOT: path.join(ROOT, 'public', 'media', 'unreleases'),
          RELEASE_MANIFEST_OUT: unreleasesManifestPath,
        },
      }),
    )
  }
  router.use('/permissions', createPermissionsRouter({ db }))
  router.use('/shop', createAdminShopRouter({ db }))
  router.use('/gallery', createAdminGalleryRouter())
  router.use('/video', createAdminVideoRouter())
  router.use('/radio', createAdminRadioRouter({ db, manifestPath }))
  router.use('/site-config', createAdminSiteConfigRouter({ db }))
  router.use('/banners', createAdminBannersRouter({ db }))
  router.use('/users', createAdminUsersRouter({ db }))
  router.use('/content', createAdminContentRouter({ store: contentStore! }))
  if (projectStore) router.use('/projects', createAdminProjectsRouter({ store: projectStore }))
  router.use('/submissions', createadminsubmissionsrouter({ db }))
  router.use('/support', createadminsupportrouter({ db }))
  router.use('/artists', createadminartistsrouter({ db }))

  router.get('/special', requireAdmin, (_req, res) => {
    return res.status(200).json({ ok: true, special: getSpecialData(db) })
  })

  router.put('/special', requireAdmin, (req, res) => {
    try {
      const special = saveSpecialData(db, req.body?.special)
      broadcastSpecial(special)
      return res.status(200).json({ ok: true, special })
    } catch (err) {
      console.error('save special failed', err)
      return res.status(500).json({ ok: false, error: 'Failed to save special content' })
    }
  })

  router.get('/config', requireAdmin, (_req, res) => {
    const features = getFeatureFlags(db)
    return res.status(200).json({
      ok: true,
      features: { ...features, trackingAutoUpdate: Boolean(getOptionalEnv('CDEK_CLIENT_ID', '') || getOptionalEnv('RUSSIAN_POST_TOKEN', '')) }
    })
  })

  return router
}
