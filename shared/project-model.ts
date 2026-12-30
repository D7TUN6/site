export type ProjectKind = 'hlds' | 'minecraft'

export type ServerProject = {
  slug: string
  title: string
  description: string
  image: string
  color: string
  kind: ProjectKind
  host: string
  port: number
  order: number
  body: string
}

export const PROJECT_KINDS = ['hlds', 'minecraft'] as const

const SAFE_SLUG = /^[a-z0-9][a-z0-9._-]*$/i
const SAFE_COLOR = /^#[0-9a-f]{3,8}$/i

function asString(value: unknown, max = 200_000): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function asPort(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return fallback
  const port = Math.trunc(num)
  return port >= 1 && port <= 65535 ? port : fallback
}

function asOrder(value: unknown, fallback = 100): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(-100000, Math.min(100000, Math.trunc(num)))
}

export function sanitizeProject(input: unknown, fallbackSlug = 'project'): ServerProject {
  const src = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const rawSlug = asString(src.slug, 100).trim()
  const slug = SAFE_SLUG.test(rawSlug) ? rawSlug : fallbackSlug
  const kind: ProjectKind = src.kind === 'minecraft' ? 'minecraft' : 'hlds'
  const colorRaw = asString(src.color, 20).trim()
  const title = asString(src.title, 200).trim() || slug
  return {
    slug,
    title,
    description: asString(src.description, 1000).trim(),
    image: asString(src.image, 2000).trim(),
    color: SAFE_COLOR.test(colorRaw) ? colorRaw : kind === 'minecraft' ? '#5ee08a' : '#f5d13d',
    kind,
    host: asString(src.host, 255).trim(),
    port: asPort(src.port, kind === 'minecraft' ? 25565 : 27015),
    order: asOrder(src.order),
    body: asString(src.body, 100_000).trim(),
  }
}

function parseFrontmatterValue(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  if (value.startsWith('"')) {
    try {
      const parsed = JSON.parse(value)
      return typeof parsed === 'string' ? parsed : String(parsed)
    } catch {
      return value.replace(/^"|"$/g, '')
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'")
  }
  return value
}

function parseFrontmatter(source: string): { frontmatter: Record<string, string>; body: string } {
  const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return { frontmatter: {}, body: normalized.trim() }
  const end = normalized.indexOf('\n---\n', 4)
  if (end === -1) return { frontmatter: {}, body: normalized.trim() }
  const frontmatter: Record<string, string> = {}
  for (const line of normalized.slice(4, end).split('\n')) {
    const sep = line.indexOf(':')
    if (sep === -1) continue
    const key = line.slice(0, sep).trim()
    if (!key) continue
    frontmatter[key] = parseFrontmatterValue(line.slice(sep + 1))
  }
  return { frontmatter, body: normalized.slice(end + 5).trim() }
}

function formatFrontmatterValue(key: string, value: string): string {
  if (key === 'slug' || key === 'kind' || key === 'color' || key === 'host') {
    if (value && !/[\s"']/.test(value)) return value
  }
  if (/^[A-Za-z0-9][A-Za-z0-9 _./:@#-]*$/.test(value) && !/[#:]\s/.test(value)) return value
  return JSON.stringify(value)
}

export function parseProjectMdx(source: string, fallbackSlug = 'project'): ServerProject {
  const { frontmatter, body } = parseFrontmatter(source)
  const port = frontmatter.port ? Number(frontmatter.port) : undefined
  const order = frontmatter.order ? Number(frontmatter.order) : undefined
  return sanitizeProject(
    {
      ...frontmatter,
      slug: frontmatter.slug || fallbackSlug,
      port,
      order,
      body,
    },
    fallbackSlug,
  )
}

export function serializeProjectMdx(projectInput: ServerProject): string {
  const project = sanitizeProject(projectInput, projectInput.slug)
  const fields: Array<[string, string]> = [
    ['slug', project.slug],
    ['title', project.title],
    ['description', project.description],
    ['image', project.image],
    ['color', project.color],
    ['kind', project.kind],
    ['host', project.host],
    ['port', String(project.port)],
    ['order', String(project.order)],
  ]
  const lines = ['---', ...fields.map(([key, value]) => `${key}: ${formatFrontmatterValue(key, value)}`), '---']
  if (project.body) lines.push('', project.body)
  return `${lines.join('\n').trimEnd()}\n`
}
