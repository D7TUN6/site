import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { requireAdmin } from '../../middleware/require-auth.js'
import { getOptionalEnv } from '../../lib/config.js'
import type { ReleaseDownloadService } from '../../lib/release-download-service.js'
import { createAdminAuthRouter } from './auth.js'
import { createAdminOrdersRouter } from './orders.js'
import { createAdminReleasesRouter } from './releases.js'
import { createAdminShopRouter } from './shop.js'
import { createAdminGalleryRouter } from './gallery.js'
import { createAdminVideoRouter } from './video.js'
import { createAdminRadioRouter } from './radio.js'
import { createAdminSiteConfigRouter, getFeatureFlags } from './site-config.js'
import { createAdminBannersRouter } from './banners.js'
import { createAdminUsersRouter } from './users.js'
import { createAdminContentRouter } from './content.js'
import { createadminsubmissionsrouter } from './submissions.js'
import { createadminsupportrouter } from './support.js'
import { createadminartistsrouter } from './artists.js'

export function createAdminRouter({ db, manifestPath, releaseService, contentRoot }: { db: DatabaseSync; manifestPath: string; releaseService: ReleaseDownloadService; contentRoot: string }) {
  const router = express.Router()

  console.error('ADMIN ROUTER INITIALIZED')

  router.use('/', createAdminAuthRouter({ db })); router.use('/auth', createAdminAuthRouter({ db }))
  router.use('/orders', createAdminOrdersRouter({ db }))
  router.use('/releases', createAdminReleasesRouter({ releaseService }))
  router.use('/shop', createAdminShopRouter({ db }))
  router.use('/gallery', createAdminGalleryRouter())
  router.use('/video', createAdminVideoRouter())
  router.use('/radio', createAdminRadioRouter({ db, manifestPath }))
  router.use('/site-config', createAdminSiteConfigRouter({ db }))
  router.use('/banners', createAdminBannersRouter({ db }))
  router.use('/users', createAdminUsersRouter({ db }))
  router.use('/content', createAdminContentRouter({ contentRoot }))
  router.use('/submissions', createadminsubmissionsrouter({ db }))
  router.use('/support', createadminsupportrouter({ db }))
  router.use('/artists', createadminartistsrouter({ db }))

  router.get('/config', requireAdmin, (_req, res) => {
    const features = getFeatureFlags(db)
    return res.status(200).json({
      ok: true,
      features: { ...features, trackingAutoUpdate: Boolean(getOptionalEnv('CDEK_CLIENT_ID', '') || getOptionalEnv('RUSSIAN_POST_TOKEN', '')) }
    })
  })

  return router
}
