import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

const DIST = path.join(process.cwd(), 'dist')
const htmlPath = path.join(DIST, 'index.html')

const html = await readFile(htmlPath, 'utf-8')

const cssMatch = html.match(/<link\s+rel="stylesheet"[^>]*href="([^"]*\.css)"[^>]*\/?>/i)
if (!cssMatch) {
  console.warn('inline-css: stylesheet link not found, leaving as-is')
  process.exit(0)
}

const cssPath = path.join(DIST, cssMatch[1].replace(/^\//, ''))
const css = await readFile(cssPath, 'utf-8')

// Critical-CSS strategy: we do NOT inline the full 165KB stylesheet into every
// prerendered head (that is ~149KB unused rules per route + render-blocking +
// the exact thing the LH unused-css audit flags). Instead keep it as an
// external immutable, cacheable file referenced by a <link> in the head; the
// prerender step swaps in a <style data-critical> with only the rules that
// match each route's own prerendered DOM (see scripts/critical-css.ts).
console.log(`inline-css: kept ${path.basename(cssPath)} (${css.length} bytes) as external stylesheet`)
