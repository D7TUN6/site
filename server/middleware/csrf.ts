import type { RequestHandler } from 'express'

// Cookie-authenticated mutating requests must come from our own origin.
// Bearer-token requests are not ambient credentials and skip the check;
// requests without cookies carry no session to abuse.
export function csrfProtection(): RequestHandler {
  return (req, res, next) => {
    const method = req.method.toUpperCase()
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next()
    if (req.headers.authorization) return next()
    const cookie = req.headers.cookie || ''
    if (!cookie) return next()

    const fetchSite = req.headers['sec-fetch-site']
    if (typeof fetchSite === 'string' && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      res.status(403).json({ error: 'Forbidden' })
      return
    }

    const origin = req.headers.origin
    if (typeof origin === 'string' && origin.length > 0) {
      let originHost: string
      try {
        originHost = new URL(origin).host
      } catch {
        res.status(403).json({ error: 'Forbidden' })
        return
      }
      if (originHost !== req.headers.host) {
        res.status(403).json({ error: 'Forbidden' })
        return
      }
    }

    return next()
  }
}
