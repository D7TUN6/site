import { NewsIndex } from './news'
import { BlogIndex } from './blog'
import { writeTab } from '@/lib/tabMemory'
import { PageContent } from '../page-content'
import { usePageContent } from '@/lib/content-pages'
import type { ContentModule } from '../../../shared/content-model'
import type { Lang } from '@/types/content'

export function MediaSpacePage(props: {
  lang: Lang
  navigate: (href: string, event?: MouseEvent) => void
  navNews: string
  navBlog: string
  initialTab?: 'news' | 'blog'
}) {
  const tab = () => props.initialTab ?? 'news'
  const pick = (next: 'news' | 'blog') => {
    writeTab('media-space', next)
    props.navigate(`/media-space/${next}`)
  }
  const page = usePageContent(() => `media-space.${tab()}`)
  const renderDynamic = (module: ContentModule) => {
    if (module.type === 'news') {
      return <NewsIndex lang={props.lang} navigate={props.navigate} navNews={props.navNews} />
    }
    if (module.type === 'blog') {
      return <BlogIndex lang={props.lang} navigate={props.navigate} navBlog={props.navBlog} />
    }
    return null
  }
  return (
    <div class="media-space-page">
      <h1>media space</h1>
      <div class="media-space-switch" role="tablist" aria-label="media space">
        <button
          type="button"
          role="tab"
          aria-selected={tab() === 'news'}
          class={`shop-btn${tab() === 'news' ? ' is-active' : ''}`}
          onClick={() => pick('news')}
        >
          site news
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab() === 'blog'}
          class={`shop-btn${tab() === 'blog' ? ' is-active' : ''}`}
          onClick={() => pick('blog')}
        >
          blog posts
        </button>
      </div>
      <PageContent page={page()} lang={props.lang} renderDynamic={renderDynamic} />
    </div>
  )
}
