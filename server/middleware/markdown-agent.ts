import type { Request, Response, NextFunction } from 'express'
import { htmlToMarkdown, estimateTokens } from '../lib/markdown.js'
import fs from 'node:fs'
import path from 'node:path'

const MARKDOWN_ACCEPT = /text\/markdown/

export function markdownAgentMiddleware(distDir: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const accept = req.get('accept') || ''

    if (!MARKDOWN_ACCEPT.test(accept)) {
      return next()
    }

    const ext = path.extname(req.path)
    if (ext && ext !== '.html' && ext !== '.htm') {
      return next()
    }

    if (req.path.startsWith('/api/') || req.path.startsWith('/media/') || req.path.startsWith('/assets/')) {
      return next()
    }

    try {
      const htmlPath = path.join(distDir, 'index.html')
      const html = fs.readFileSync(htmlPath, 'utf-8')

      const markdown = htmlToMarkdown(html)
      const mdTokens = estimateTokens(markdown)
      const origTokens = estimateTokens(html)

      res.set('Content-Type', 'text/markdown; charset=utf-8')
      res.set('x-markdown-tokens', String(mdTokens))
      res.set('x-original-tokens', String(origTokens))
      res.set('Vary', 'Accept')

      res.send(markdown)
    } catch (err) {
      console.error('[markdown-agent]', err)
      next()
    }
  }
}
