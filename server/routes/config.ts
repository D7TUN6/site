import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { getOptionalEnv } from '../lib/config.js'
import { getFeatureFlags } from '../routes/admin/site-config.js'
import { listActiveBanners } from '../routes/admin/banners.js'

let configDb: DatabaseSync | null = null

export function initConfigDb(db: DatabaseSync) {
  configDb = db
}

export function createConfigRouter() {
  const router = express.Router()
  router.get('/', (_req, res) => {
    const features = configDb ? getFeatureFlags(configDb) : {}
    const banners: Record<string, Array<{ id: number; text: string }>> = {}
    if (configDb) {
      for (const page of ['shop', 'music', 'main', 'bio', 'donate', 'news', 'blog', 'gallery', 'video', 'radio']) {
        banners[page] = listActiveBanners(configDb, page)
      }
    }
    res.setHeader('Cache-Control', 'no-store')
    return res.status(200).json({
      ok: true,
      features,
      banners,
      yandexMapsApiKey: getOptionalEnv('YANDEX_MAPS_JS_API_KEY', '') || getOptionalEnv('YANDEX_MAPS_API_KEY', '') || null,
      yandexSearchEnabled: Boolean(getOptionalEnv('YANDEX_MAPS_SEARCH_API_KEY', '')),
      yookassa: {
        shopId: getOptionalEnv('YOOKASSA_SHOP_ID', '') || null,
        returnUrl: getOptionalEnv('YOOKASSA_RETURN_URL', '') || null,
      },
    })
  })
  return router
}
