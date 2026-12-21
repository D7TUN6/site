import { For, Show, createEffect, createResource, createSignal, onCleanup } from 'solid-js'
import { Heart, Download } from 'lucide-solid'
import { getVideoEntries, getVideoEntry, getVideoStats, recordVideoView, toggleVideoLike } from '@/lib/api/video.js'
import { CustomVideoPlayer } from '@/components/VideoPlayer.js'
import { closePip, openPip, pipProgress, pipSession } from '@/lib/pip-player.js'
import { VideoRecommendations } from '@/components/VideoRecommendations.js'
import { SkeletonBlock } from '@/components/skeleton'
import type { Lang } from '@/types/content.js'

function parseStamp(value: string): number | null {
  const parts = value.split(':').map((part) => Number(part))
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) return null
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return parts[0] * 3600 + parts[1] * 60 + parts[2]
}

const RICH_TOKEN = /(https?:\/\/[^\s]+)|(\d{1,2}:\d{2}(?::\d{2})?)/g

type RichPart = { kind: 'text' | 'url' | 'time'; value: string; time?: number }

function RichLine(props: { line: string; onSeek: (time: number) => void }) {
  const parts = () => {
    const out: RichPart[] = []
    let last = 0
    for (const match of props.line.matchAll(RICH_TOKEN)) {
      const at = match.index ?? 0
      if (at > last) out.push({ kind: 'text', value: props.line.slice(last, at) })
      if (match[1]) {
        out.push({ kind: 'url', value: match[1] })
      } else {
        const time = parseStamp(match[2])
        out.push(time === null ? { kind: 'text', value: match[2] } : { kind: 'time', value: match[2], time })
      }
      last = at + match[0].length
    }
    if (last < props.line.length) out.push({ kind: 'text', value: props.line.slice(last) })
    return out
  }
  return (
    <>
      <For each={parts()}>
        {(part) =>
          part.kind === 'url' ? (
            <a class="video-desc-link" href={part.value} target="_blank" rel="noopener noreferrer">
              {part.value}
            </a>
          ) : part.kind === 'time' ? (
            <button type="button" class="video-desc-time" onClick={() => props.onSeek(part.time!)}>
              {part.value}
            </button>
          ) : (
            <>{part.value}</>
          )
        }
      </For>
    </>
  )
}

export function VideoEntryPage(props: {
  lang: Lang
  slug: string
  navigate: (href: string, event?: MouseEvent) => void
  back: string
}) {
  const [data] = createResource(
    () => props.slug,
    (s) => getVideoEntry(s),
  )
  const [stats, setStats] = createSignal<{ totalViews: number; totalLikes: number; userLiked: boolean } | null>(null)
  const [allEntries] = createResource(() => getVideoEntries())
  const [liked, setLiked] = createSignal(false)
  const [likeCount, setLikeCount] = createSignal(0)
  const [viewRecorded, setViewRecorded] = createSignal(false)
  const [seekReq, setSeekReq] = createSignal<{ time: number; nonce: number } | null>(null)
  const [handoff, setHandoff] = createSignal<{ time: number; playing: boolean } | null>(null)
  let pipSnap = { playing: false, currentTime: 0 }

  // Returning to this entry takes over from the PiP player.
  createEffect(() => {
    const d = data()
    const pip = pipSession()
    if (!d || !pip) return
    if (d.entry.sources.some((s) => s.url === pip.src)) {
      const resume = { time: pipProgress.time, playing: pipProgress.playing }
      closePip()
      setHandoff(resume)
      setSeekReq({ time: resume.time, nonce: Date.now() })
    } else {
      // A different video was opened: the floating player must not keep
      // playing over the new one.
      closePip()
    }
  })

  // Leaving the page while playing ejects the video into the site PiP.
  onCleanup(() => {
    const d = data()
    if (!d || !pipSnap.playing) return
    const source = d.entry.sources.find((s) => !/mpegurl|m3u8/i.test(s.type)) ?? d.entry.sources[0]
    if (!source) return
    openPip({
      src: source.url,
      type: source.type,
      title: d.entry.title,
      poster: d.entry.thumbnail || undefined,
      startAt: pipSnap.currentTime,
    })
  })

  createEffect(() => {
    const d = data()
    if (!d) return
    getVideoStats(d.entry.slug)
      .then((s) => {
        setStats(s)
        setLiked(s.userLiked)
        setLikeCount(s.totalLikes)
      })
      .catch(() => {})
  })

  createEffect(() => {
    const d = data()
    if (!d || viewRecorded()) return
    const entry = d.entry
    if (!entry.sources.length) return
    setViewRecorded(true)
    recordVideoView(entry.slug, 0, false).catch(() => {})
  })

  function handleTimeUpdate(current: number, duration: number) {
    if (!data()) return
    const pct = duration > 0 ? current / duration : 0
    if (pct >= 0.9 && !viewRecorded()) {
      recordVideoView(data()!.entry.slug, current, true).catch(() => {})
    }
  }

  function seek(time: number) {
    setSeekReq({ time, nonce: Date.now() })
  }

  async function handleLike() {
    const d = data()
    if (!d) return
    try {
      const res = await toggleVideoLike(d.entry.slug)
      setLiked(res.liked)
      setLikeCount((c) => c + (res.liked ? 1 : -1))
    } catch {
      console.warn('Failed to toggle video like')
    }
  }

  function handleDownload() {
    const d = data()
    if (!d) return
    const sources = d.entry.sources
    if (sources.length === 0) return
    // Prefer non-HLS source for download (mp4, webm, etc.)
    const source = sources.find((s) => !/mpegurl|m3u8/i.test(s.type)) ?? sources[sources.length - 1]
    const ext = source.type.includes('webm') ? 'webm' : 'mp4'
    const a = document.createElement('a')
    a.href = source.url
    a.download = `${d.entry.slug}${source.resolution ? `-${source.resolution}` : ''}.${ext}`
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  return (
    <Show
      when={data()}
      fallback={
        <div class="video-entry-page">
          <div class="video-entry-main">
            <a
              class="content-link-plain"
              href={`/${props.lang}/video`}
              onClick={(e) => props.navigate(`/${props.lang}/video`, e)}
            >
              {props.back}
            </a>
            <div class="video-player-wrap">
              <SkeletonBlock height="0" class="sk-cover-56" />
            </div>
            <div class="video-entry-info">
              <SkeletonBlock height="24px" width="60%" class="sk-mb-8" />
              <div class="sk-row sk-gap-8 sk-items-center">
                <SkeletonBlock height="14px" width="80px" />
                <SkeletonBlock height="14px" width="100px" />
              </div>
            </div>
            <div class="sk-col sk-gap-6 sk-mt-11">
              <SkeletonBlock height="12px" width="100%" />
              <SkeletonBlock height="12px" width="80%" />
            </div>
          </div>
        </div>
      }
    >
      {(d) => {
        const entry = () => d().entry
        return (
          <div class="video-entry-page">
            <div class="video-entry-main">
              <a
                class="content-link-plain"
                href={`/${props.lang}/video`}
                onClick={(e) => props.navigate(`/${props.lang}/video`, e)}
              >
                {props.back}
              </a>
              <Show when={entry().sources.length > 0}>
                <div class="video-player-wrap">
                  <CustomVideoPlayer
                    sources={entry().sources}
                    poster={entry().thumbnail || undefined}
                    chapters={entry().chapters}
                    seekTo={seekReq()}
                    autoPlay={handoff()?.playing ?? false}
                    onTimeUpdate={handleTimeUpdate}
                    onPlaybackState={(playing, currentTime) => {
                      pipSnap = { playing, currentTime }
                    }}
                  />
                </div>
              </Show>

              <div class="video-entry-info">
                <h1 class="video-entry-title">{entry().title}</h1>
                <div class="video-entry-metrics">
                  <span class="video-entry-views">
                    {stats()?.totalViews ?? 0} {'views'}
                  </span>
                  <span class="video-entry-sep">&bull;</span>
                  <span class="video-entry-date">{entry().date}</span>
                  <div class="video-entry-spacer" />
                  <Show when={entry().sources.some((s) => !/mpegurl|m3u8/i.test(s.type))}>
                    <button
                      type="button"
                      class="video-entry-like"
                      onClick={handleDownload}
                      aria-label={'Download video'}
                    >
                      <Download size={18} />
                    </button>
                  </Show>
                  <button
                    type="button"
                    class={`video-entry-like${liked() ? ' is-liked' : ''}`}
                    onClick={handleLike}
                    aria-label={'Like'}
                  >
                    <Heart size={18} />
                    <span class="video-entry-like-count">{likeCount()}</span>
                  </button>
                </div>
              </div>

              <Show when={entry().description}>
                <div class="video-entry-desc">
                  <For each={(entry().description ?? '').replace(/\\n/g, '\n').split('\n')}>
                    {(line) => (
                      <div class="video-desc-line">
                        <Show when={line.trim()} fallback={<>&nbsp;</>}>
                          <RichLine line={line} onSeek={seek} />
                        </Show>
                      </div>
                    )}
                  </For>
                </div>
              </Show>

            </div>

            <Show when={allEntries()}>
              <VideoRecommendations
                entries={allEntries()!.entries}
                currentSlug={entry().slug}
                lang={props.lang}
                navigate={props.navigate}
              />
            </Show>
          </div>
        )
      }}
    </Show>
  )
}
