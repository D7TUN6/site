import type { Request, Response, NextFunction } from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { getFeatureFlags } from '../routes/admin/site-config.js'

let featureDb: DatabaseSync | null = null

export function initFeatureToggle(db: DatabaseSync) {
  featureDb = db
}

export function requireFeature(feature: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!featureDb) return next()
    const flags = getFeatureFlags(featureDb)
    if (flags[feature] === false) {
      return res.status(503).json({ error: 'This section is currently disabled for maintenance' })
    }
    next()
  }
}
