type SkeletonBlockProps = {
  width?: string
  height?: string
  class?: string
}

function dimensionClass(prefix: 'w' | 'h', value: string) {
  return `sk-${prefix}-${value.replace(/%|px/g, (m) => (m === '%' ? 'p' : ''))}`
}

export function SkeletonBlock(props: SkeletonBlockProps) {
  const classes = () =>
    ['sk', dimensionClass('w', props.width ?? '100%'), dimensionClass('h', props.height ?? '13px'), props.class]
      .filter(Boolean)
      .join(' ')

  return <div class={classes()} aria-hidden="true" />
}

function MusicSkeleton() {
  return (
    <div>
      <SkeletonBlock height="29px" width="160px" class="sk-mb-16" />
      <div class="music-filters">
        <div class="form-field music-filter">
          <SkeletonBlock height="11px" width="48px" class="sk-mb-5" />
          <SkeletonBlock height="30px" />
        </div>
        <div class="form-field music-filter">
          <SkeletonBlock height="11px" width="64px" class="sk-mb-5" />
          <SkeletonBlock height="30px" />
        </div>
        <div class="form-field music-filter">
          <SkeletonBlock height="11px" width="48px" class="sk-mb-5" />
          <SkeletonBlock height="30px" />
        </div>
        <div class="form-field music-filter">
          <SkeletonBlock height="11px" width="56px" class="sk-mb-5" />
          <SkeletonBlock height="30px" />
        </div>
      </div>
      <div class="music-sections">
        <div class="music-section">
          <SkeletonBlock height="19px" width="120px" class="sk-mb-11" />
          <div class="music-grid">
            {Array.from({ length: 12 }, () => (
              <div class="release-card" aria-hidden="true">
                <SkeletonBlock height="0" class="sk-cover-100" />
                <div class="sk-pad-y-6">
                  <SkeletonBlock height="10px" width="80%" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function ReleaseSkeleton() {
  return (
    <div class="release-player">
      <SkeletonBlock height="11px" width="80px" class="sk-mb-11" />
      <div class="release-player-top">
        <SkeletonBlock height="123px" width="131px" class="sk-shrink-0" />
        <div class="release-player-main">
          <div class="sk-row sk-gap-11 sk-items-center sk-mb-8">
            <SkeletonBlock height="38px" width="38px" />
            <div class="sk-col sk-gap-6 sk-flex-1">
              <SkeletonBlock height="11px" width="80px" />
              <SkeletonBlock height="16px" width="60%" />
            </div>
          </div>
          <SkeletonBlock height="10px" width="30%" class="sk-mb-8" />
          <div class="sk-row sk-gap-6 sk-mb-11">
            <SkeletonBlock height="19px" width="48px" />
            <SkeletonBlock height="19px" width="48px" />
          </div>
          <SkeletonBlock height="6px" width="100%" class="sk-mb-8" />
        </div>
      </div>
      <div class="sk-col sk-gap-6 sk-mt-16">
        {Array.from({ length: 6 }, () => (
          <div class="sk-row sk-gap-8 sk-items-center">
            <SkeletonBlock width="22px" height="11px" />
            <SkeletonBlock height="10px" class="sk-flex-1" />
            <SkeletonBlock width="32px" height="10px" />
          </div>
        ))}
      </div>
      <SkeletonBlock height="29px" width="96px" class="sk-mt-16 sk-mb-11" />
      <SkeletonBlock height="60px" width="100%" />
    </div>
  )
}

function GallerySkeleton() {
  return (
    <div>
      <SkeletonBlock height="29px" width="144px" class="sk-mb-16" />
      <div class="shop-filters">
        <div class="form-field shop-filter">
          <SkeletonBlock height="11px" width="48px" class="sk-mb-5" />
          <SkeletonBlock height="30px" />
        </div>
      </div>
      <div class="gallery-grid">
        {Array.from({ length: 8 }, () => (
          <div class="gallery-card" aria-hidden="true">
            <SkeletonBlock height="0" class="sk-cover-75" />
            <div class="sk-pad-y-6">
              <SkeletonBlock height="10px" width="70%" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function GalleryEntrySkeleton() {
  return (
    <div class="sk-col sk-gap-11">
      <SkeletonBlock height="11px" width="80px" />
      <SkeletonBlock height="22px" width="50%" />
      <div class="sk-row sk-gap-6">
        <SkeletonBlock height="19px" width="48px" />
        <SkeletonBlock height="19px" width="64px" />
      </div>
      <div class="gallery-detail-grid">
        {Array.from({ length: 6 }, () => (
          <SkeletonBlock height="0" class="sk-cover-75" />
        ))}
      </div>
    </div>
  )
}

function VideoSkeleton() {
  return (
    <div>
      <SkeletonBlock height="29px" width="112px" class="sk-mb-16" />
      <div class="shop-filters">
        <div class="form-field shop-filter">
          <SkeletonBlock height="11px" width="48px" class="sk-mb-5" />
          <SkeletonBlock height="30px" />
        </div>
        <div class="form-field shop-filter">
          <SkeletonBlock height="11px" width="48px" class="sk-mb-5" />
          <SkeletonBlock height="30px" />
        </div>
      </div>
      <div class="video-grid">
        {Array.from({ length: 6 }, () => (
          <div class="video-card" aria-hidden="true">
            <div class="video-thumb-wrap">
              <SkeletonBlock height="0" class="sk-cover-56" />
              <span class="video-duration">
                <SkeletonBlock height="11px" width="32px" />
              </span>
            </div>
            <span class="video-title sk-pad-5">
              <SkeletonBlock height="9px" width="85%" />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function VideoEntrySkeleton() {
  return (
    <div class="video-entry-page">
      <div class="video-entry-main">
        <SkeletonBlock height="11px" width="80px" class="sk-mb-11" />
        <div class="video-player-wrap">
          <SkeletonBlock height="0" class="sk-cover-56" />
        </div>
        <div class="video-entry-info">
          <SkeletonBlock height="22px" width="60%" class="sk-mb-8" />
          <div class="video-entry-metrics">
            <SkeletonBlock height="11px" width="80px" />
            <SkeletonBlock height="11px" width="64px" />
          </div>
        </div>
        <div class="sk-col sk-gap-6 sk-mt-11">
          <SkeletonBlock height="10px" width="100%" />
          <SkeletonBlock height="10px" width="80%" />
        </div>
      </div>
      <div class="video-recs">
        {Array.from({ length: 4 }, () => (
          <div class="sk-row sk-gap-8 sk-items-center">
            <SkeletonBlock height="0" class="sk-cover-56 sk-w-120 sk-shrink-0" />
            <SkeletonBlock height="10px" width="80px" />
          </div>
        ))}
      </div>
    </div>
  )
}

function RadioSkeleton() {
  return (
    <div>
      <SkeletonBlock height="29px" width="96px" class="sk-mb-16" />
      <div class="radio-player">
        <SkeletonBlock height="30px" width="80px" />
        <div class="radio-info">
          <SkeletonBlock height="11px" width="96px" />
        </div>
      </div>
      <div class="radio-now-playing">
        <SkeletonBlock height="120px" width="120px" />
        <div class="sk-col sk-gap-6 sk-flex-1">
          <SkeletonBlock height="13px" width="60%" />
          <SkeletonBlock height="11px" width="40%" />
          <SkeletonBlock height="10px" width="50%" />
          <div class="sk-row sk-gap-7 sk-items-center sk-mt-4">
            <SkeletonBlock height="10px" width="32px" />
            <SkeletonBlock height="7px" width="100%" />
            <SkeletonBlock height="10px" width="32px" />
          </div>
        </div>
      </div>
      <SkeletonBlock height="14px" width="144px" class="sk-mt-19 sk-mb-10" />
      <div class="radio-schedule">
        <div class="sk-col sk-gap-8">
          {Array.from({ length: 5 }, () => (
            <div class="sk-row sk-gap-11 sk-items-center">
              <SkeletonBlock height="11px" width="64px" />
              <SkeletonBlock height="11px" width="80px" />
              <SkeletonBlock height="11px" width="100px" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function ShopSkeleton() {
  return (
    <div>
      <SkeletonBlock height="29px" width="112px" class="sk-mb-16" />
      <SkeletonBlock height="48px" width="100%" class="sk-mb-16" />
      <div class="shop-filters">
        <div class="form-field shop-filter">
          <SkeletonBlock height="11px" width="48px" class="sk-mb-5" />
          <SkeletonBlock height="30px" />
        </div>
        <div class="form-field shop-filter">
          <SkeletonBlock height="11px" width="64px" class="sk-mb-5" />
          <SkeletonBlock height="30px" />
        </div>
        <div class="form-field shop-filter">
          <SkeletonBlock height="11px" width="48px" class="sk-mb-5" />
          <SkeletonBlock height="30px" />
        </div>
      </div>
      <div class="shop-grid">
        {Array.from({ length: 8 }, () => (
          <div class="shop-card" aria-hidden="true">
            <div class="shop-card-link">
              <div class="shop-cover-wrap">
                <SkeletonBlock height="0" class="sk-cover-100" />
              </div>
              <div class="shop-card-meta">
                <SkeletonBlock height="10px" width="80%" class="sk-mb-5" />
                <SkeletonBlock height="11px" width="40%" />
              </div>
            </div>
            <SkeletonBlock height="29px" width="100%" />
          </div>
        ))}
      </div>
    </div>
  )
}

function ShopProductSkeleton() {
  return (
    <div class="shop-product">
      <SkeletonBlock height="11px" width="80px" class="sk-mb-11" />
      <div class="sk-row sk-gap-16">
        <div class="shop-gallery sk-w-224 sk-shrink-0">
          <SkeletonBlock height="0" class="sk-cover-100" />
          <div class="sk-row sk-gap-6 sk-mt-8">
            {Array.from({ length: 4 }, () => (
              <SkeletonBlock height="45px" width="45px" />
            ))}
          </div>
        </div>
        <div class="shop-product-main sk-flex-1 sk-min-460">
          <SkeletonBlock height="19px" width="70%" class="sk-mb-8" />
          <SkeletonBlock height="14px" width="30%" class="sk-mb-8" />
          <SkeletonBlock height="16px" width="20%" class="sk-mb-11" />
          <div class="sk-row sk-gap-8 sk-mb-11">
            <SkeletonBlock height="30px" width="80px" />
            <SkeletonBlock height="30px" width="96px" />
          </div>
          <SkeletonBlock height="60px" width="100%" />
        </div>
      </div>
    </div>
  )
}

function AccountSkeleton() {
  return (
    <div class="account">
      <div class="account-head">
        <SkeletonBlock height="14px" width="160px" />
        <SkeletonBlock height="29px" width="80px" />
      </div>
      <div class="sk-col sk-gap-13">
        {Array.from({ length: 3 }, () => (
          <div class="sk-col sk-gap-8 sk-pad-13 sk-card">
            <SkeletonBlock height="14px" width="120px" />
            <SkeletonBlock height="30px" width="100%" />
            <SkeletonBlock height="30px" width="100%" />
          </div>
        ))}
      </div>
    </div>
  )
}

function DefaultSkeleton() {
  return (
    <div class="sk-col sk-gap-11">
      <SkeletonBlock height="29px" width="192px" />
      <SkeletonBlock height="11px" width="60%" />
      <SkeletonBlock height="11px" width="80%" />
      <SkeletonBlock height="11px" width="40%" />
    </div>
  )
}

function ProjectSkeleton() {
  return (
    <div>
      <SkeletonBlock height="29px" width="144px" class="sk-mb-16" />
      <div class="projects-grid">
        {Array.from({ length: 3 }, () => (
          <div class="release-card" aria-hidden="true">
            <div class="progressive-cover release-cover">
              <SkeletonBlock height="0" class="sk-cover-100" />
            </div>
            <div class="sk-pad-y-6">
              <SkeletonBlock height="10px" width="80%" class="sk-mb-5" />
              <SkeletonBlock height="8px" width="60%" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function OssMigrationSkeleton() {
  return (
    <div>
      <SkeletonBlock height="29px" width="224px" class="sk-mb-16" />
      <SkeletonBlock height="14px" width="60%" class="sk-mb-19" />
      <div class="sk-col sk-gap-13">
        {Array.from({ length: 4 }, () => (
          <div class="sk-col sk-gap-6">
            <SkeletonBlock height="11px" width="70%" />
            <SkeletonBlock height="30px" width="100%" />
          </div>
        ))}
      </div>
      <SkeletonBlock height="30px" width="112px" class="sk-mt-19" />
    </div>
  )
}

function HeapCardSkeleton() {
  return (
    <div class="heap-card sk-relative sk-pad-11" aria-hidden="true">
      <SkeletonBlock height="10px" width="48px" class="sk-absolute sk-top-8 sk-right-8" />
      <SkeletonBlock height="10px" width="64px" class="sk-mb-8" />
      <SkeletonBlock height="14px" width="80%" class="sk-mb-6" />
      <SkeletonBlock height="10px" width="32px" class="sk-absolute sk-bottom-8 sk-right-8" />
    </div>
  )
}

function BlogSkeleton() {
  return (
    <div>
      <SkeletonBlock height="29px" width="128px" class="sk-mb-6" />
      <SkeletonBlock height="11px" width="208px" class="sk-mb-16" />
      <div class="blog-grid heap-grid">
        {Array.from({ length: 6 }, () => (
          <HeapCardSkeleton />
        ))}
      </div>
      <div class="sk-row sk-gap-8 sk-items-center sk-mt-16">
        <SkeletonBlock height="30px" width="80px" />
        <SkeletonBlock height="11px" width="80px" />
      </div>
    </div>
  )
}

function NewsSkeleton() {
  return (
    <div>
      <SkeletonBlock height="29px" width="96px" class="sk-mb-6" />
      <SkeletonBlock height="11px" width="240px" class="sk-mb-16" />
      <div class="blog-grid heap-grid">
        {Array.from({ length: 6 }, () => (
          <HeapCardSkeleton />
        ))}
      </div>
      <div class="sk-row sk-gap-8 sk-items-center sk-mt-16">
        <SkeletonBlock height="30px" width="80px" />
        <SkeletonBlock height="11px" width="80px" />
      </div>
    </div>
  )
}

export function PageSkeleton(props: { route: string }) {
  const kind = () => {
    const route = props.route
    if (route === 'music' || route === 'arts/music') return 'music'
    if (route.startsWith('music/') || route.startsWith('arts/music/')) return 'release'
    if (route === 'gallery' || route === 'arts/gallery') return 'gallery'
    if (route.startsWith('gallery/') || route.startsWith('arts/gallery/')) return 'gallery-entry'
    if (route === 'video' || route === 'arts/video') return 'video'
    if (route.startsWith('video/') || route.startsWith('arts/video/')) return 'video-entry'
    if (route === 'radio' || route === 'arts/radio') return 'radio'
    if (route === 'shop' || route === 'give-money/merch') return 'shop'
    if (route.startsWith('shop/') || route.startsWith('give-money/merch/')) return 'shop-product'
    if (route === 'account') return 'account'
    if (route === 'projects' || route === 'arts/projects') return 'projects'
    if (route === 'projects/oss-migrator' || route === 'arts/projects/oss-migrator') return 'oss-migrator'
    if (route === 'blog' || route === 'media-space/blog' || route.startsWith('media-space/blog/')) return 'blog'
    if (route === 'news' || route === 'media-space/news' || route.startsWith('media-space/news/')) return 'news'
    return 'default'
  }
  return (
    <div class="sk-page">
      {kind() === 'music' && <MusicSkeleton />}
      {kind() === 'release' && <ReleaseSkeleton />}
      {kind() === 'gallery' && <GallerySkeleton />}
      {kind() === 'gallery-entry' && <GalleryEntrySkeleton />}
      {kind() === 'video' && <VideoSkeleton />}
      {kind() === 'video-entry' && <VideoEntrySkeleton />}
      {kind() === 'radio' && <RadioSkeleton />}
      {kind() === 'shop' && <ShopSkeleton />}
      {kind() === 'shop-product' && <ShopProductSkeleton />}
      {kind() === 'account' && <AccountSkeleton />}
      {kind() === 'projects' && <ProjectSkeleton />}
      {kind() === 'oss-migrator' && <OssMigrationSkeleton />}
      {kind() === 'blog' && <BlogSkeleton />}
      {kind() === 'news' && <NewsSkeleton />}
      {kind() === 'default' && <DefaultSkeleton />}
    </div>
  )
}
