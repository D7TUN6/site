import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  parseProjectMdx,
  sanitizeProject,
  serializeProjectMdx,
  type ServerProject,
} from '../../shared/project-model.js'

const SAFE_SLUG = /^[a-z0-9][a-z0-9._-]*$/i

function safeSlug(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const slug = path.basename(value.trim())
  return SAFE_SLUG.test(slug) ? slug : null
}

function sortProjects(projects: ServerProject[]): ServerProject[] {
  return projects.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
}

export function createProjectStore(opts: { seedRoot: string; dataRoot: string }) {
  const seedDir = path.join(opts.seedRoot, 'projects')
  const dataDir = path.join(opts.dataRoot, 'projects')

  function seedPath(slug: string) {
    return path.join(seedDir, `${slug}.mdx`)
  }

  function dataPath(slug: string) {
    return path.join(dataDir, `${slug}.mdx`)
  }

  function readProjectFile(file: string, slug: string): ServerProject {
    const parsed = parseProjectMdx(readFileSync(file, 'utf8'), slug)
    return sanitizeProject({ ...parsed, slug }, slug)
  }

  function listProjects(): ServerProject[] {
    const bySlug = new Map<string, ServerProject>()
    for (const [dir, isData] of [
      [seedDir, false],
      [dataDir, true],
    ] as const) {
      let entries: string[] = []
      try {
        entries = readdirSync(dir)
      } catch {
        continue
      }
      for (const file of entries) {
        if (!file.endsWith('.mdx')) continue
        const slug = file.replace(/\.mdx$/i, '')
        if (!SAFE_SLUG.test(slug)) continue
        try {
          const project = readProjectFile(path.join(dir, file), slug)
          if (isData || !bySlug.has(slug)) bySlug.set(slug, project)
        } catch {}
      }
    }
    return sortProjects([...bySlug.values()])
  }

  function getProject(slugInput: string): ServerProject | null {
    const slug = safeSlug(slugInput)
    if (!slug) return null
    const dataFile = dataPath(slug)
    if (existsSync(dataFile)) {
      try {
        return readProjectFile(dataFile, slug)
      } catch {
        return null
      }
    }
    const seedFile = seedPath(slug)
    if (existsSync(seedFile)) {
      try {
        return readProjectFile(seedFile, slug)
      } catch {
        return null
      }
    }
    return null
  }

  function getProjectRaw(slugInput: string): {
    project: ServerProject
    content: string
    raw: string
    source: 'data' | 'seed'
  } | null {
    const slug = safeSlug(slugInput)
    if (!slug) return null
    const dataFile = dataPath(slug)
    if (existsSync(dataFile)) {
      const content = readFileSync(dataFile, 'utf8')
      const project = sanitizeProject({ ...parseProjectMdx(content, slug), slug }, slug)
      return { project, content, raw: content, source: 'data' }
    }
    const seedFile = seedPath(slug)
    if (existsSync(seedFile)) {
      const content = readFileSync(seedFile, 'utf8')
      const project = sanitizeProject({ ...parseProjectMdx(content, slug), slug }, slug)
      return { project, content, raw: content, source: 'seed' }
    }
    return null
  }

  function writeData(slug: string, content: string) {
    mkdirSync(dataDir, { recursive: true })
    const dest = dataPath(slug)
    const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`
    writeFileSync(tmp, content, 'utf8')
    try {
      renameSync(tmp, dest)
    } catch {
      writeFileSync(dest, content, 'utf8')
      try {
        unlinkSync(tmp)
      } catch {}
    }
  }

  function saveProject(slugInput: string, input: unknown): ServerProject {
    const slug = safeSlug(slugInput)
    if (!slug) throw new Error('Invalid project slug')
    const project = sanitizeProject({ ...(input as Record<string, unknown>), slug }, slug)
    writeData(slug, serializeProjectMdx(project))
    return project
  }

  function saveProjectRaw(slugInput: string, raw: string): ServerProject {
    const slug = safeSlug(slugInput)
    if (!slug) throw new Error('Invalid project slug')
    const parsed = parseProjectMdx(raw, slug)
    const project = sanitizeProject({ ...parsed, slug }, slug)
    writeData(slug, serializeProjectMdx(project))
    return project
  }

  return {
    seedDir,
    dataDir,
    listProjects,
    getProject,
    getProjectRaw,
    saveProject,
    saveProjectRaw,
  }
}

export type ProjectStore = ReturnType<typeof createProjectStore>
