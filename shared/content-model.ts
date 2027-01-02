export type ContentBlock = {
  id: string
  type: string
  text?: string
  [key: string]: unknown
}

export type ContentModule = {
  id: string
  type: string
  title: string
  config: Record<string, unknown>
  blocks: ContentBlock[]
}

export type ContentChapter = {
  id: string
  title: string
  config: Record<string, unknown>
  modules: ContentModule[]
}

export type ContentPage = {
  key: string
  title: string
  chapters: ContentChapter[]
}

export const CONTENT_PAGE_KEYS = [
  'whois',
  'my-stuff.music',
  'my-stuff.projects',
  'my-stuff.radio',
  'my-stuff.video',
  'my-stuff.gallery',
  'media-space.news',
  'media-space.blog',
  'give-money.merch',
  'give-money.donate',
] as const

export type ContentPageKey = (typeof CONTENT_PAGE_KEYS)[number]

export const CONTENT_MODULE_TYPES = [
  'prose',
  'gallery',
  'link-tree',
  'dep-graph',
  'genre-map',
  'special-thanks',
  'special-webring',
  'special-otoring',
  'special-banner',
  'now-listening',
  'system-status',
  'links',
  'discography',
  'feed',
  'production-status',
  'html',
] as const

export const CONTENT_BLOCK_TYPES = [
  'heading',
  'paragraph',
  'html',
  'quote',
  'image',
  'list',
  'link',
  'graph-item',
  'json',
  'card',
  'site',
  'link-button',
] as const

function safeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`
}

function asString(value: unknown, max = 200_000): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function cloneJson(value: unknown, depth = 0): unknown {
  if (depth > 64) return null
  if (typeof value === 'string') return value.slice(0, 200_000)
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  if (typeof value === 'boolean' || value === null) return value
  if (Array.isArray(value)) return value.slice(0, 5000).map((v) => cloneJson(v, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, 200)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
      out[key] = cloneJson(v, depth + 1)
    }
    return out
  }
  return null
}

function cloneConfig(value: unknown): Record<string, unknown> {
  const cloned = cloneJson(value ?? {})
  return cloned && typeof cloned === 'object' && !Array.isArray(cloned)
    ? (cloned as Record<string, unknown>)
    : {}
}

function sanitizeBlock(raw: unknown): ContentBlock {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const type = asString(src.type, 60) || 'paragraph'
  const id = asString(src.id, 100) || safeId('block')
  const out: ContentBlock = { id, type }
  if (typeof src.text === 'string') out.text = src.text.slice(0, 200_000)
  for (const [key, value] of Object.entries(src)) {
    if (key === 'id' || key === 'type' || key === 'text') continue
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    out[key] = cloneJson(value)
  }
  if (type === 'image') {
    out.src = asString(src.src, 2000)
    out.alt = asString(src.alt, 500)
    out.caption = asString(src.caption, 2000)
    out.href = asString(src.href, 2000)
  } else if (type === 'heading') {
    out.level = Math.max(2, Math.min(4, Math.round(asNumber(src.level, 2))))
  } else if (type === 'link') {
    out.label = asString(src.label, 500)
    out.href = asString(src.href, 2000)
    out.logo = asString(src.logo, 500)
    out.warn = asString(src.warn, 500)
    out.desc = asString(src.desc, 1000)
    out.img = asString(src.img, 2000)
  } else if (type === 'graph-item') {
    out.group = asString(src.group, 300)
    out.label = asString(src.label, 300)
    out.href = asString(src.href, 2000)
    out.logo = asString(src.logo, 500)
    out.warn = asString(src.warn, 500)
  } else if (type === 'card') {
    out.name = asString(src.name, 300)
    out.role = asString(src.role, 300)
    out.avatar = asString(src.avatar, 2000)
    out.href = asString(src.href, 2000)
    out.url = asString(src.url, 2000)
  } else if (type === 'site') {
    out.name = asString(src.name, 300)
    out.url = asString(src.url, 2000)
    out.badge = asString(src.badge, 2000)
    out.owner = asString(src.owner, 300)
  } else if (type === 'link-button') {
    out.label = asString(src.label, 500)
    out.href = asString(src.href, 2000)
  }
  return out
}

function sanitizeModule(raw: unknown): ContentModule {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const blocksInput = Array.isArray(src.blocks) ? src.blocks : []
  return {
    id: asString(src.id, 100) || safeId('module'),
    type: asString(src.type, 60) || 'prose',
    title: asString(src.title, 1000),
    config: cloneConfig(src.config),
    blocks: blocksInput.slice(0, 500).map(sanitizeBlock),
  }
}

function sanitizeChapter(raw: unknown): ContentChapter {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const modulesInput = Array.isArray(src.modules) ? src.modules : []
  return {
    id: asString(src.id, 100) || safeId('chapter'),
    title: asString(src.title, 2000),
    config: cloneConfig(src.config),
    modules: modulesInput.slice(0, 100).map(sanitizeModule),
  }
}

export function sanitizeContentPage(input: unknown, fallbackKey = 'whois'): ContentPage {
  const src = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const chaptersInput = Array.isArray(src.chapters) ? src.chapters : []
  return {
    key: asString(src.key, 100) || fallbackKey,
    title: asString(src.title, 500) || fallbackKey,
    chapters: chaptersInput.slice(0, 100).map(sanitizeChapter),
  }
}

export function emptyContentPage(key: string, title = key): ContentPage {
  return { key, title, chapters: [] }
}

function encodeData(value: unknown): string {
  return encodeURIComponent(JSON.stringify(value ?? {}))
}

function decodeData(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(decodeURIComponent(raw))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function encodeAttr(value: string): string {
  return JSON.stringify(value)
}

function decodeAttr(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string
  } catch {
    return raw.replace(/\\"/g, '"')
  }
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([A-Za-z0-9_-]+)="((?:\\.|[^"\\])*)"/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw))) {
    attrs[match[1]] = decodeAttr(match[2])
  }
  return attrs
}

function attrsFor(values: Record<string, string | undefined>): string {
  return Object.entries(values)
    .filter(([, value]) => typeof value === 'string' && value.length > 0)
    .map(([key, value]) => `${key}=${encodeAttr(value as string)}`)
    .join(' ')
}

function blockData(block: ContentBlock): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(block)) {
    if (key === 'id' || key === 'type' || key === 'text') continue
    data[key] = value
  }
  return data
}

export function serializeContentPage(page: ContentPage): string {
  const lines: string[] = ['---', `page: ${page.key.replace(/\r?\n/g, ' ')}`, `title: ${page.title.replace(/\r?\n/g, ' ')}`, '---', '']
  for (const chapter of page.chapters) {
    lines.push(`<Chapter ${attrsFor({ id: chapter.id, title: chapter.title, data: encodeData(chapter.config) })}>`)
    for (const module of chapter.modules) {
      lines.push(
        `  <Module ${attrsFor({
          id: module.id,
          type: module.type,
          title: module.title,
          data: encodeData(module.config),
        })}>`,
      )
      for (const block of module.blocks) {
        const attrs = attrsFor({ id: block.id, type: block.type, data: encodeData(blockData(block)) })
        if (typeof block.text === 'string' && block.text.length > 0) {
          lines.push(`    <Block ${attrs}>`)
          lines.push(block.text.replace(/\r\n/g, '\n'))
          lines.push('    </Block>')
        } else {
          lines.push(`    <Block ${attrs} />`)
        }
      }
      lines.push('  </Module>')
    }
    lines.push('</Chapter>')
    lines.push('')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

export function parseContentMdx(source: string, fallbackKey = 'whois'): ContentPage {
  const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  let frontmatter: Record<string, string> = {}
  let body = normalized
  if (normalized.startsWith('---\n')) {
    const end = normalized.indexOf('\n---\n', 4)
    if (end !== -1) {
      frontmatter = {}
      for (const line of normalized.slice(4, end).split('\n')) {
        const sep = line.indexOf(':')
        if (sep === -1) continue
        const key = line.slice(0, sep).trim()
        const value = line
          .slice(sep + 1)
          .trim()
          .replace(/^['"]|['"]$/g, '')
        if (key) frontmatter[key] = value
      }
      body = normalized.slice(end + 5)
    }
  }
  const page: ContentPage = {
    key: frontmatter.page || fallbackKey,
    title: frontmatter.title || frontmatter.page || fallbackKey,
    chapters: [],
  }
  let chapter: ContentChapter | null = null
  let module: ContentModule | null = null
  let block: ContentBlock | null = null
  let collecting: string[] | null = null

  for (const rawLine of body.split('\n')) {
    if (collecting !== null) {
      if (rawLine.trim() === '</Block>') {
        if (block) block.text = collecting.join('\n').replace(/^\n+|\n+$/g, '')
        collecting = null
        block = null
      } else {
        collecting.push(rawLine)
      }
      continue
    }
    const line = rawLine.trim()
    if (!line) continue
    if (line.startsWith('<Chapter ')) {
      const attrs = parseAttrs(line)
      chapter = {
        id: attrs.id || safeId('chapter'),
        title: attrs.title || '',
        config: decodeData(attrs.data),
        modules: [],
      }
      page.chapters.push(chapter)
      continue
    }
    if (line === '</Chapter>') {
      chapter = null
      module = null
      continue
    }
    if (line.startsWith('<Module ') && chapter) {
      const attrs = parseAttrs(line)
      module = {
        id: attrs.id || safeId('module'),
        type: attrs.type || 'prose',
        title: attrs.title || '',
        config: decodeData(attrs.data),
        blocks: [],
      }
      chapter.modules.push(module)
      continue
    }
    if (line === '</Module>') {
      module = null
      continue
    }
    if (line.startsWith('<Block ') && module) {
      const selfClosing = line.endsWith('/>')
      const attrs = parseAttrs(line)
      block = {
        id: attrs.id || safeId('block'),
        type: attrs.type || 'paragraph',
        ...decodeData(attrs.data),
      }
      module.blocks.push(block)
      if (selfClosing) {
        block = null
      } else {
        collecting = []
      }
    }
  }
  return sanitizeContentPage(page, fallbackKey)
}

export function pageTitleForKey(key: string): string {
  switch (key) {
    case 'whois':
      return 'whois'
    case 'my-stuff.music':
      return 'my stuff // music'
    case 'my-stuff.projects':
      return 'my stuff // projects'
    case 'my-stuff.radio':
      return 'my stuff // radio'
    case 'my-stuff.video':
      return 'my stuff // video'
    case 'my-stuff.gallery':
      return 'my stuff // gallery'
    case 'media-space.news':
      return 'media space // news'
    case 'media-space.blog':
      return 'media space // blog'
    case 'give-money.merch':
      return 'give money // merch'
    case 'give-money.donate':
      return 'give money // donate'
    default:
      return key
  }
}

export function isContentPageKey(key: string): key is ContentPageKey {
  return (CONTENT_PAGE_KEYS as readonly string[]).includes(key)
}
