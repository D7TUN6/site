import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buildPageMeta, injectMetaIntoHtml } from '../../shared/page-meta'
import { parseProjectMdx, serializeProjectMdx } from '../../shared/project-model'
import { createProjectStore } from '../../server/lib/project-store'

describe('server projects', () => {
  test('seed MDX round-trips', () => {
    for (const slug of ['thecombox-deathmatch', 'thecombox-minecraft']) {
      const project = parseProjectMdx(readFileSync(`content/projects/${slug}.mdx`, 'utf8'), slug)
      expect(parseProjectMdx(serializeProjectMdx(project), slug)).toEqual(project)
    }
  })

  test('edits persist independently of the seeds', () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), 'project-test-'))
    try {
      const store = createProjectStore({ seedRoot: path.resolve('content'), dataRoot })
      const original = store.getProject('thecombox-deathmatch')!
      store.saveProject(original.slug, { ...original, description: 'updated description' })
      const reloaded = createProjectStore({ seedRoot: path.resolve('content'), dataRoot })
      expect(reloaded.getProject(original.slug)?.description).toBe('updated description')
      expect(reloaded.getProjectRaw(original.slug)?.source).toBe('data')
    } finally {
      rmSync(dataRoot, { recursive: true, force: true })
    }
  })

  test('generates escaped, route-specific crawler metadata', () => {
    const meta = buildPageMeta({ pathname: '/arts/projects/thecombox-deathmatch', origin: 'https://example.test', project: {
      slug: 'thecombox-deathmatch', title: 'Server & friends', description: 'Live server', image: '/cover.webp',
    } })
    const html = injectMetaIntoHtml('<html><head><title>old</title></head><body></body></html>', meta)
    expect(html).toContain('<title>Server &amp; friends</title>')
    expect(html).toContain('content="https://example.test/cover.webp"')
    expect(html).toContain('href="https://example.test/arts/projects/thecombox-deathmatch"')
    expect(buildPageMeta({ pathname: '/radio', origin: 'https://example.test' }).description).toBe('D7TUN6 FM degenerate radio')
  })
})
