import { For, Show, createMemo } from 'solid-js'
import type { Lang } from '@/types/content'
import { cssUrl } from '@/lib/media'
import { useProjects } from '@/lib/project-pages'

type Project = {
  id: string
  title: { ru: string; en: string }
  description: { ru: string; en: string }
  icon: string
  iconPreview?: string
  color: string
  link: string
  route?: string
  external?: string
  action?: 'icepeak'
}

const staticProjects: Project[] = [
  {
    id: 'oss-migrator',
    title: { ru: 'Переход на свободное ПО', en: 'oss-migrator' },
    description: {
      ru: 'Интерактивный помощник для перехода с проприетарного ПО на свободное',
      en: "my old final school project's product, kinda cringy",
    },
    icon: '/media/image/projects/oss-migrator.webp',
    iconPreview: '/media/image/projects/oss-migrator-preview.webp',
    color: '#4caf50',
    link: '/oss-migrator',
  },
  {
    id: 'combox-platform',
    title: { ru: 'combox platform', en: 'combox platform' },
    description: {
      ru: 'message platform built by emily and d7tun6. frontend is shitty, sorry :p',
      en: 'message platform built by emily and d7tun6. frontend is shitty, sorry :p',
    },
    icon: '/media/image/projects/combox-platform.jpg',
    color: '#4caf50',
    link: '',
    external: 'https://cb.neome.uk',
  },
  {
    id: 'shakalizator',
    title: { ru: 'shakalizator', en: 'shakalizator' },
    description: {
      ru: 'bot that gracefully reduces quality of any media for memes and fun',
      en: 'bot that gracefully reduces quality of any media for memes and fun',
    },
    icon: '/media/image/projects/shakalizator.jpg',
    color: '#f5d13d',
    link: '',
    external: 'https://t.me/SHAKALEBUCHIBOT',
  },
  {
    id: 'blurt-bot',
    title: { ru: 'blurt-bot', en: 'blurt-bot' },
    description: {
      ru: 'telegram bot chat manager & funs',
      en: 'telegram bot chat manager & funs',
    },
    icon: '/media/image/projects/blurt.jpg',
    color: '#35d461',
    link: '',
    external: 'https://t.me/blurt_d7tun6_bot',
  },
  {
    id: 'dvigunchik',
    title: { ru: 'dvigunchik', en: 'dvigunchik' },
    description: {
      ru: 'bot powered by second-order markov chains, python and sqlite brain for garbage text generation',
      en: 'bot powered by second-order markov chains, python and sqlite brain for garbage text generation',
    },
    icon: '/media/image/projects/dvigunchik.jpg',
    color: '#ff8a3d',
    link: '',
    external: 'https://t.me/dvigunchikbot',
  },
  {
    id: 'sn0wflakeos-icepeak',
    title: { ru: 'sn0wflakeOS/icepeak', en: 'sn0wflakeOS/icepeak' },
    description: {
      ru: 'моя hobby операционная система, запускается эфемерно в браузере',
      en: 'my hobby operating system, booted ephemerally in your browser',
    },
    icon: '/media/image/projects/icepeak.png',
    color: '#8ecae6',
    link: '',
    action: 'icepeak',
  },
  {
    id: 'thecombox',
    title: { ru: 'thecombox', en: 'thecombox' },
    description: {
      ru: "my community that grow up from the zhora's discussion collapse and survived",
      en: "my community that grow up from the zhora's discussion collapse and survived",
    },
    icon: '/media/image/projects/thecombox.jpg',
    color: '#7c5cff',
    link: '',
    external: 'https://d7tun6.neome.uk/thecombox/',
  },
  {
    id: 'alesis-midiverb-ii-web',
    title: { ru: 'alesis midiverb ii web', en: 'alesis midiverb ii web' },
    description: {
      ru: 'standalone midiverb ii emulation. file player, microphone and virtual cable input, full hardware controls',
      en: 'standalone midiverb ii emulation. file player, microphone and virtual cable input, full hardware controls',
    },
    icon: '/media/image/projects/alesis.png',
    color: '#ff3a26',
    link: '',
    route: '/midiverb',
  },
]

export function ProjectsIndex(props: { lang: Lang; navigate: (href: string, event?: MouseEvent) => void; showTitle?: boolean }) {
  const storedProjects = useProjects()
  const projects = createMemo<Project[]>(() => [
    ...staticProjects,
    ...storedProjects().map((project) => ({
      id: project.slug,
      title: { ru: project.title, en: project.title },
      description: { ru: project.description, en: project.description },
      icon: project.image,
      color: project.color,
      link: '',
      route: `/arts/projects/${project.slug}`,
    })),
  ])
  return (
    <div class="projects-index">
      <Show when={props.showTitle !== false}>
        <h1>{'projects'}</h1>
      </Show>
      <div class="projects-grid">
        <For each={projects()}>
          {(project) => (
            <a
              href={project.external ?? `${project.route ?? `/arts/projects${project.link}`}`}
              class="release-card"
              target={project.external ? '_blank' : undefined}
              rel={project.external ? 'noopener noreferrer' : undefined}
              onClick={(e) => {
                if (project.action === 'icepeak') {
                  e.preventDefault()
                  window.location.href = '/api/projects/icepeak/runner'
                  return
                }
                if (project.external) return
                props.navigate(project.external ?? `${project.route ?? `/arts/projects${project.link}`}`, e)
              }}
            >
              <div
                class="progressive-cover release-cover"
                style={`background-image:${cssUrl(project.iconPreview || project.icon)}`}
              >
                <img
                  src={project.icon}
                  alt={project.title['en']}
                  loading="lazy"
                  decoding="async"
                  onLoad={(e) => e.currentTarget.classList.add('loaded')}
                />
              </div>
              <span class="release-title">{project.title['en'].toLowerCase()}</span>
              <span class="project-card-desc">
                {project.description['en'].toLowerCase()}
              </span>
            </a>
          )}
        </For>
      </div>
    </div>
  )
}
