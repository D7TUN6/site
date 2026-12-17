// Guards the approved visual design against silent regressions.
//
// The 2026-11-29 incident: a rebuild from a stale src/styles tree replaced the
// live stylesheet with an older glass/uppercase design and nothing failed. This
// check runs as part of `bun run build` and refuses to produce a deployable
// bundle when the recovered design layer (src/styles/design-latest.css) is
// missing from the output.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const assetsDir = 'dist/assets'

let files = []
try {
  files = readdirSync(assetsDir).filter((name) => name.endsWith('.css'))
} catch {
  console.error('verify:design: dist/assets is missing — run vite build first')
  process.exit(1)
}

if (files.length === 0) {
  console.error('verify:design: no CSS assets found in dist/assets')
  process.exit(1)
}

const css = files.map((name) => readFileSync(join(assetsDir, name), 'utf8')).join('\n')
const totalBytes = files.reduce((sum, name) => sum + statSync(join(assetsDir, name)).size, 0)

const required = [
  ['.site-footer', 'site footer layout'],
  ['.footer-badges', 'footer badge row'],
  ['.footer-badge', 'footer badge styling'],
  ['.vhs-cassette', 'VHS empty-state artwork'],
  ['.home-offline', 'offline module placeholder'],
  ['.release-cover-missing-art', 'missing-cover placeholder'],
  ['font-size:93.75%', 'compact root font size'],
]

const problems = []
for (const [needle, label] of required) {
  if (!css.includes(needle)) problems.push(`missing ${label} (${needle})`)
}

const glass = css.match(/-?backdrop-filter:(?!none)[^;}]*/g) ?? []
if (glass.length > 0) {
  problems.push(`transparent/glass surfaces reintroduced (${glass.length} backdrop-filter declarations)`)
}

if (totalBytes < 150_000) {
  problems.push(`CSS bundle is only ${totalBytes} bytes — the design layer looks absent`)
}

if (problems.length > 0) {
  console.error('verify:design: FAILED')
  for (const problem of problems) console.error(`  - ${problem}`)
  console.error('  The approved design lives in src/styles/design-latest.css and must be imported last in src/index.tsx.')
  process.exit(1)
}

console.log(`verify:design: ok (${totalBytes} bytes, ${files.length} css asset(s))`)
