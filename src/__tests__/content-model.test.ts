import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  parseContentMdx,
  sanitizeContentPage,
  serializeContentPage,
  type ContentModule,
} from '../../shared/content-model'

function whoisModules(): ContentModule[] {
  const raw = readFileSync(path.join(process.cwd(), 'content/pages/whois.mdx'), 'utf8')
  return parseContentMdx(raw, 'whois').chapters.flatMap((chapter) => chapter.modules)
}

describe('content model', () => {
  test('preserves deep nested module config through parse, sanitize and serialize', () => {
    let node: Record<string, unknown> = { name: 'leaf', tag: true, links: ['root'] }
    for (let i = 0; i < 16; i++) node = { name: `level-${i}`, children: [node], links: [`sibling-${i}`] }
    const page = sanitizeContentPage({
      key: 'whois',
      title: 'whois',
      chapters: [
        {
          id: 'chapter',
          title: 'test',
          config: {},
          modules: [
            {
              id: 'module',
              type: 'genre-map',
              title: 'map',
              config: { tree: [node], decaying: [], tags: ['root'] },
              blocks: [],
            },
          ],
        },
      ],
    })
    const roundTrip = parseContentMdx(serializeContentPage(page), 'whois')
    const tree = roundTrip.chapters[0].modules[0].config.tree as Array<Record<string, unknown>>
    let cursor = tree[0]
    for (let i = 15; i >= 0; i--) {
      expect(cursor.name).toBe(`level-${i}`)
      cursor = (cursor.children as Array<Record<string, unknown>>)[0]
    }
    expect(cursor.name).toBe('leaf')
    expect(cursor.tag).toBe(true)
  })

  test('whois seed keeps rich modules and markup language warnings editable', () => {
    const modules = whoisModules()
    const types = new Set(modules.map((module) => module.type))
    for (const type of [
      'dep-graph',
      'genre-map',
      'link-tree',
      'special-thanks',
      'special-banner',
      'special-webring',
      'special-otoring',
    ]) {
      expect(types.has(type)).toBe(true)
    }
    const languages = modules.find((module) => module.title === 'programming languages')
    expect(languages?.type).toBe('link-tree')
    const warnings = (languages?.blocks ?? [])
      .filter((block) => typeof block.warn === 'string' && block.warn.length > 0)
      .map((block) => block.label)
    expect(warnings).toEqual(['html', 'css', 'xml'])
  })
})
