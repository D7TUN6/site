import { describe, it, expect } from 'bun:test'
import { canonicalRoutePath, parsePathname } from '@/lib/router'

describe('canonical unprefixed routes', () => {
  it('keeps canonical tab and detail paths intact', () => {
    const cases: Array<[string, string]> = [
      ['/arts/music', 'arts/music'],
      ['/arts/music/b-twin', 'arts/music/b-twin'],
      ['/arts/music/tag/idm', 'arts/music/tag/idm'],
      ['/arts/projects', 'arts/projects'],
      ['/arts/projects/oss-migrator', 'arts/projects/oss-migrator'],
      ['/arts/radio', 'arts/radio'],
      ['/arts/video', 'arts/video'],
      ['/arts/video/debug-log-d7tun6', 'arts/video/debug-log-d7tun6'],
      ['/arts/gallery', 'arts/gallery'],
      ['/arts/gallery/release-covers', 'arts/gallery/release-covers'],
      ['/media-space/news', 'media-space/news'],
      ['/media-space/news/site-launch', 'media-space/news/site-launch'],
      ['/media-space/blog', 'media-space/blog'],
      ['/media-space/blog/post-slug', 'media-space/blog/post-slug'],
      ['/give-money/merch', 'give-money/merch'],
      ['/give-money/merch/b-twin', 'give-money/merch/b-twin'],
      ['/give-money/donate', 'give-money/donate'],
      ['/analogue/b-twin', 'analogue/b-twin'],
      ['/exethyl/exethyl', 'exethyl/exethyl'],
      ['/unreleases/unreleases-01', 'unreleases/unreleases-01'],
      ['/account', 'account'],
      ['/cart', 'cart'],
    ]
    for (const [path, route] of cases) {
      const parsed = parsePathname(path)
      expect(parsed.route).toBe(route)
      expect(parsed.canonicalPath).toBe(path)
      expect(canonicalRoutePath(path)).toBe(path)
    }
  })

  it('normalizes legacy locale and top-level aliases to canonical paths', () => {
    const cases: Array<[string, string, string]> = [
      ['/', 'whois', '/'],
      ['/en', 'whois', '/'],
      ['/bio', 'whois', '/whois'],
      ['/en/whois', 'whois', '/whois'],
      ['/arts', 'arts/music', '/arts/music'],
      ['/music', 'arts/music', '/arts/music'],
      ['/en/music', 'arts/music', '/arts/music'],
      ['/en/music/b-twin', 'arts/music/b-twin', '/arts/music/b-twin'],
      ['/ru/music/b-twin', 'arts/music/b-twin', '/arts/music/b-twin'],
      ['/music/b-twin', 'arts/music/b-twin', '/arts/music/b-twin'],
      ['/projects', 'arts/projects', '/arts/projects'],
      ['/projects/oss-migrator', 'arts/projects/oss-migrator', '/arts/projects/oss-migrator'],
      ['/radio', 'arts/radio', '/arts/radio'],
      ['/en/video/debug-log-d7tun6', 'arts/video/debug-log-d7tun6', '/arts/video/debug-log-d7tun6'],
      ['/gallery/release-covers', 'arts/gallery/release-covers', '/arts/gallery/release-covers'],
      ['/news', 'media-space/news', '/media-space/news'],
      ['/news/site-launch', 'media-space/news/site-launch', '/media-space/news/site-launch'],
      ['/blog/post-slug', 'media-space/blog/post-slug', '/media-space/blog/post-slug'],
      ['/media-space', 'media-space/news', '/media-space/news'],
      ['/shop', 'give-money/merch', '/give-money/merch'],
      ['/shop/b-twin', 'give-money/merch/b-twin', '/give-money/merch/b-twin'],
      ['/give-money', 'give-money/merch', '/give-money/merch'],
      ['/give-money/nothing', 'give-money/donate', '/give-money/donate'],
      ['/donate', 'give-money/donate', '/give-money/donate'],
    ]
    for (const [path, route, canonical] of cases) {
      const parsed = parsePathname(path)
      expect(parsed.route).toBe(route)
      expect(parsed.canonicalPath).toBe(canonical)
      expect(canonicalRoutePath(path)).toBe(canonical)
    }
  })

  it('strips trailing slashes and preserves query strings and hashes', () => {
    expect(canonicalRoutePath('/arts/radio/')).toBe('/arts/radio')
    expect(canonicalRoutePath('/en/give-money/merch?x=1#top')).toBe('/give-money/merch?x=1#top')
    expect(canonicalRoutePath('/media-space/blog/../x')).toBe('/media-space/blog/../x')
  })

  it('leaves unknown routes untouched so they reach the 404 page', () => {
    const parsed = parsePathname('/does-not-exist')
    expect(parsed.route).toBe('does-not-exist')
    expect(parsed.canonicalPath).toBe('/does-not-exist')
    expect(canonicalRoutePath('/does-not-exist')).toBe('/does-not-exist')
  })
})
