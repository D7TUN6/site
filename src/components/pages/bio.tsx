import { For, Show, createSignal, type JSX } from 'solid-js'
import type { Lang } from '@/types/content'

type GraphItem = { label: string; href?: string; logo?: string }
type GraphGroup = { title: string; items: GraphItem[] }

const BIO_IMG = '/media/image/bio'
const LOGO = (slug: string) => `${BIO_IMG}/logos/${slug.includes('.') ? slug : `${slug}.svg`}`

const OS_LIST: GraphItem[] = [
  { label: 'nixos', href: 'https://nixos.org/', logo: 'nixos' },
  { label: 'gentoo', href: 'https://www.gentoo.org/', logo: 'gentoo' },
  { label: 'debian', href: 'https://www.debian.org/', logo: 'debian' },
  { label: 'alpine', href: 'https://www.alpinelinux.org/', logo: 'alpinelinux' },
  { label: 'freebsd', href: 'https://www.freebsd.org/', logo: 'freebsd' },
]

const LANG_LIST: GraphItem[] = [
  { label: 'c', href: 'https://en.cppreference.com/w/c', logo: 'c' },
  { label: 'python', href: 'https://www.python.org/', logo: 'python' },
  { label: 'go', href: 'https://go.dev/', logo: 'go' },
  { label: 'html', href: 'https://developer.mozilla.org/en-US/docs/Web/HTML', logo: 'html5' },
  { label: 'css', href: 'https://developer.mozilla.org/en-US/docs/Web/CSS', logo: 'css' },
  { label: 'javascript', href: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript', logo: 'javascript' },
  { label: 'rust', href: 'https://www.rust-lang.org/', logo: 'rust' },
]

const ARTIST_GROUPS: GraphGroup[] = [
  { title: 'friends', items: ['exethyl', 'ev', 'ukjent', 'tyrael (dod spell)', 'pathetic christ', 'grib gnomov'].map((label) => ({ label })) },
  {
    title: 'idm / braindance / breakcore / ambient',
    items: [
      'aphex twin', 'squarepusher', 'boards of canada', 'autechre', 'venetian snares', 'daed',
      'greenwasher', 'simonn', 'iceleaps', 'p1nkf1re', '4rd', 'juno club', 'usedcvnt',
      'samplequence', 'rx-101', 'tysk raider', 'analord', 'nasenbluten',
    ].map((label) => ({ label })),
  },
  {
    title: 'dark electronic',
    items: [
      'salem', 'crystal castles', 'blvck ceiling', 'pastel ghost', 'summer of haze', 'crim3s',
      'sidewalks and skeletons', 'mr.kitty (used to)', 'glwzbll', 'niteboi', 'southstar', 'syko',
      'trevor something', 'mareux',
    ].map((label) => ({ label })),
  },
  {
    title: 'edm',
    items: [
      'creo', 'waterflame', 'f-777', 'teminite', 'dimrain47', 'geoxor', 'xtrullor', 'dj nate',
      'meganeko', 'bossfight', 'derpcat', 'colbreakz', 'rukkus', 'dex arson', 'boomkitty',
      'lockyn', 'cysmix', 'thefatrat', 'djvi', 'roy bee',
    ].map((label) => ({ label })),
  },
  { title: 'eurodance / jumpstyle', items: ['romanceplanet'].map((label) => ({ label })) },
  { title: 'synthpop / synthwave', items: ['depeche mode', 'alphaville', 'pet shop boys'].map((label) => ({ label })) },
  { title: 'rock', items: ['aerosmith', 'кино', 'foo fighters'].map((label) => ({ label })) },
  { title: 'metal', items: ['rammstein', 'metallica'].map((label) => ({ label })) },
  { title: 'alternative', items: ['pixies', 'tame impala', 'europe', 'daft punk', 'panchiko'].map((label) => ({ label })) },
  { title: 'indie rock', items: ['duster'].map((label) => ({ label })) },
  { title: 'indie', items: ['pisse'].map((label) => ({ label })) },
  { title: 'pop', items: ['mylène farmer'].map((label) => ({ label })) },
  { title: 'math rock / midwest emo', items: ['american football', 'king crimson'].map((label) => ({ label })) },
  { title: 'post rock', items: ['god is an astronaut'].map((label) => ({ label })) },
  {
    title: 'post punk',
    items: ['joy division', 'молчат дома', 'the cure', 'sonic youth', 'cocteau twins'].map((label) => ({ label })),
  },
  { title: 'emo', items: ['panic at the disco'].map((label) => ({ label })) },
  { title: 'metalcore', items: ['bring me the horizon'].map((label) => ({ label })) },
  {
    title: 'disco',
    items: ['daft punk', 'bee gees', 'michael jackson', 'stardust', 'chaka khan', 'europe'].map((label) => ({ label })),
  },
]

const SOFTWARE_GROUPS: GraphGroup[] = [
  { title: 'text/code editor', items: [{ label: 'helix', href: 'https://helix-editor.com/', logo: 'helix' }] },
  { title: 'mail', items: [{ label: 'mutt', href: 'https://www.mutt.org/', logo: 'mutt.png' }] },
  { title: 'browser', items: [{ label: 'librewolf', href: 'https://librewolf.net/', logo: 'librewolf' }] },
  { title: 'office', items: [{ label: 'libreoffice', href: 'https://www.libreoffice.org/', logo: 'libreoffice' }] },
  {
    title: 'daw',
    items: [
      { label: 'reaper', href: 'https://www.reaper.fm/', logo: 'reaper.png' },
      { label: 'renoise', href: 'https://www.renoise.com/', logo: 'renoise.png' },
      { label: 'lmms', href: 'https://lmms.io/', logo: 'lmms' },
      { label: 'caustic', href: 'https://www.singlecellsoftware.com/caustic', logo: 'caustic.jpg' },
    ],
  },
  { title: 'art/photo', items: [{ label: 'krita', href: 'https://krita.org/', logo: 'krita' }] },
]

const PROJECTS: Array<{ name: string; desc: string; href?: string; img?: string }> = [
  { name: 'site', desc: 'source code of this website — you are here' },
  {
    name: 'alesis midiverb ii web',
    desc: 'standalone midiverb ii emulation. file player, microphone and virtual cable input, full hardware controls',
    href: '/midiverb',
  },
  {
    name: 'combox platform',
    desc: 'message platform built by emily and d7tun6. frontend is shitty, sorry :p',
    href: 'https://cb.neome.uk',
    img: '/media/image/bio/combox-platform.jpg',
  },
  {
    name: 'shakalizator',
    desc: 'bot that gracefully reduces quality of any media for memes and fun',
    href: 'https://t.me/SHAKALEBUCHIBOT',
    img: '/media/image/bio/shakalizator.jpg',
  },
  {
    name: 'blurt-bot',
    desc: 'telegram bot chat manager & funs',
    href: 'https://t.me/blurt_d7tun6_bot',
    img: '/media/image/bio/blurt.jpg',
  },
  {
    name: 'dvigunchik',
    desc: 'bot powered by second-order markov chains, python and sqlite brain for garbage text generation',
    href: 'https://t.me/dvigunchikbot',
    img: '/media/image/bio/dvigunchik.jpg',
  },
  { name: 'ComBox', desc: 'messenger & thecombox production deployment' },
  { name: 'bot-shakalizator', desc: 'bot that gracefully reduces quality of any media for memes and fun' },
  { name: 'bot-dvigunchik', desc: 'bot powered by second-order markov chains, python and sqlite brain for garbage text' },
  { name: 'blurt-bot', desc: 'telegram bot chat manager & funs' },
  { name: 'Blurt', desc: 'blurt discord bot written in python' },
  { name: 'pivometr', desc: 'drinks bot' },
  { name: 'blogbot', desc: 'telegram bot written in python to push posts from my tg to my site\'s blog' },
  { name: 'BoxChat', desc: 'simple self-hosted messenger application — deprecated, use combox' },
  { name: 'oc_mon', desc: 'shitty program in C to fastly change your monitor resolution & hz in linux x11' },
  { name: 'Sn0wflakeOS-icepeak', desc: 'hobby os' },
  { name: 'NixOS-config', desc: 'my personal nixos configuration' },
  { name: 'nixpkgs', desc: 'nix packages collection & nixos fork' },
  { name: 'zynaddsubfx', desc: 'zynaddsubfx open source synthesizer' },
  { name: 'Detuned', desc: 'color palette' },
  { name: 'ArchLinux-guides', desc: 'arch linux guides for my friend' },
  { name: 'thecombox.site', desc: 'thecombox site' },
]

const PLATFORMS: GraphItem[] = [
  { label: 'bandcamp', href: 'https://d7tun6.bandcamp.com/', logo: 'bandcamp' },
  { label: 'soundcloud', href: 'https://soundcloud.com/d7tun6', logo: 'soundcloud' },
  { label: 'youtube', href: 'https://www.youtube.com/@D7TUN6', logo: 'youtube' },
  { label: 'telegram', href: 'https://t.me/d7tun6disco', logo: 'telegram' },
]

function catLines(title: string): string[] {
  if (title.length <= 24) return [title]
  const parts = title.split(' / ')
  if (parts.length < 2) return [title]
  let split = 1
  let best = Infinity
  for (let i = 1; i < parts.length; i++) {
    const diff = Math.abs(parts.slice(0, i).join(' / ').length - parts.slice(i).join(' / ').length)
    if (diff < best) {
      best = diff
      split = i
    }
  }
  return [parts.slice(0, split).join(' / '), parts.slice(split).join(' / ')]
}

function catH(title: string): number {
  return catLines(title).length > 1 ? 42 : 26
}

const ICON_PATHS: Record<string, string[]> = {"helix": ["M12.968 4.97 4.364 0v3.55c0 .449.239.863.627 1.087l4.276 2.47zm5.339 3.083-3.7 2.138 4.86 2.807c.11-.19.17-.407.17-.633V9.552c0-.452-.241-.87-.633-1.096zm1.33 12.397c0-.449-.24-.863-.627-1.087l-4.253-2.456-3.7 2.137L19.637 24zm-13.92-4.49 3.7-2.137c-2.703-1.562-4.884-2.82-4.884-2.82a1.26 1.26 0 0 0-.17.632v2.813c0 .452.242.87.634 1.096zm-.287-1.252a.93.93 0 0 1 .343-.342l12.455-7.194-.01.007.786-.455c.392-.226.633-.643.633-1.096V2.815c0-.452-.241-.87-.633-1.096l-.765-.442a.944.944 0 0 1-.005 1.617l-.006.004-13.231 7.641a1.26 1.26 0 0 0-.633 1.096v2.813c0 .453.24.87.633 1.096l.72.416h.002a.944.944 0 0 1-.29-1.252m12.873-6.652a.945.945 0 0 1-.07 1.575l-.005.004-13.231 7.641a1.26 1.26 0 0 0-.633 1.096v2.813c0 .452.24.87.633 1.096l.765.442a.945.945 0 0 1 .01-1.62l12.456-7.194-.01.006.786-.454c.392-.226.633-.644.633-1.096V9.552c0-.453-.241-.87-.633-1.096l-.697-.403z"], "librewolf": ["M12 0C5.3726 0 0 5.3726 0 12s5.3726 12 12 12 12-5.3726 12-12A12 12 0 0 0 12 0m.0306 2.4174c2.539 0 4.7927.9097 6.619 2.6718.8799.849 1.47 1.654 1.9752 2.6953.6834 1.4085.96 2.6337.96 4.2503 0 2.1282-.6144 3.9841-1.891 5.7107-.3792.513-1.1202 1.2925-1.612 1.6955-1.3487 1.1057-3.068 1.8537-4.7739 2.0774-.5894.0772-1.982.0868-2.5232.0174v.0001c-1.681-.2156-3.2887-.8859-4.6919-1.9555-.4576-.3489-1.3163-1.213-1.6911-1.702-1.0497-1.3694-1.7025-2.9237-1.9179-4.5663-.0922-.7032-.0916-1.996.0011-2.6387.4635-3.213 2.4855-5.9688 5.389-7.3449 1.3505-.64 2.5868-.9111 4.1567-.9111m-.0315 1.4514c-1.4755-.0014-2.7693.3367-4.0497 1.0586-1.1657.6572-2.3708 1.8637-3.0308 3.0342-.486.862-.8417 1.8852-.9806 2.82-.091.613-.0929 1.8301-.0036 2.417.1786 1.1746.6241 2.3354 1.27 3.3091.3527.5317.3416.5259.6528.3479.5566-.3184.7018-.4726 1.005-1.0666.3546-.6946.7336-1.3016 1.0762-1.7232.3953-.4867.4496-.5732.648-1.0327.0997-.2312.2788-.5708.3978-.7546l.2165-.3341-.28-.2753c-.372-.3655-.6814-.7802-.7395-.991-.0595-.2152.0108-.3353.2902-.4967.2825-.1632.4845-.21 1.2396-.2877.3677-.0377.7668-.1069.8925-.1547.125-.0475.4988-.251.8305-.452.9577-.5807 1.0388-.6107 1.613-.5983.485.0106.4859.0103.7734-.1635.6026-.3642 1.4681-1.0215 2.607-1.9797.2183-.1838.4286-.328.4674-.3206.161.031.457.757.5019 1.2315.0272.2878-.0285.5725-.1992 1.018-.0466.1215-.068.2375-.0477.2577.0489.0486.2165-.1607.2165-.2703 0-.1397.0924-.1557.2182-.0377.0915.0859.1705.1105.3545.1105.201 0 .2507.0186.329.1232.1332.1775.1644.6616.0625.9682-.099.2983-.3986.6423-.6704.77-.2431.1143-.7354.5951-.9658.9432-.0882.1332-.2536.411-.3675.6172-.114.2063-.305.518-.4246.6925-.2354.3436-.437.823-.6316 1.5017-.1143.3987-.1238.5025-.1285 1.3918-.0057 1.0742-.0613 1.3378-.3518 1.6686-.3301.376-.6596 1.2018-.6873 1.7225-.0175.3286-.0682.649-.1401.8862-.0317.1045.0275.1032.38-.0079 1.027-.3237 1.8638-.7588 2.6718-1.3889.4296-.335 1.1722-1.0847 1.4835-1.4978.8445-1.1202 1.419-2.5235 1.5881-3.8785.0814-.6526.0342-2.0332-.0901-2.6325-.3293-1.5875-1.039-2.9284-2.1566-4.0759-.6968-.7154-1.3311-1.187-2.1473-1.5961-1.2384-.621-2.2994-.8718-3.6932-.8733m1.516 5.314-.6964.0976-.433.5544.6966-.0978z"], "libreoffice": ["M16.365 0a.597.597 0 00-.555.352.582.582 0 00.128.635l4.985 4.996a.605.605 0 00.635.133.59.59 0 00.363-.53V.577A.605.605 0 0021.335 0zM2.661 0a.59.59 0 00-.582.59v22.82a.59.59 0 00.582.59h18.67a.59.59 0 00.59-.59V8.716a.59.59 0 00-.17-.42L13.674.182a.59.59 0 00-.42-.181zm.59 1.184h9.754l7.733 7.77v13.863H3.251z"], "lmms": ["M1.714 0A1.71 1.71 0 000 1.714v20.572C0 23.236.765 24 1.714 24h20.572A1.71 1.71 0 0024 22.286V1.714A1.71 1.71 0 0022.286 0zM12 3l9 5.143v10.286l-3 1.714-3-1.714V15l3-1.714V9.857L12 6.43 6 9.857v3.429L9 15v3.429l-3 1.714-3-1.714V8.143Z"], "krita": ["M.652.76a.625.625 0 00-.5.246c-.352.448-.035.898.362 1.262.206.189 1.77 1.794 3.428 3.527a11.054 11.054 0 011.815-1.983C3.667 2.515 1.694 1.266 1.461 1.1 1.201.914.917.762.652.76zm5.105 3.052c1.848 1.148 3.786 2.332 4.693 2.84 1.469.821 3.758 2.684 4.092 4.434.535.466 2.182 1.916 2.596 2.413.698-.211 1.518.133 2.06 1.12.866 1.583.227 3.747-1.968 4.988a5.42 5.42 0 01-.296.267l.296-.267c1.14-1.468-.714-2.44-1.175-3.864a2.06 2.06 0 01-.11-.78c-.533-.282-2.11-1.452-2.795-1.965-1.801.16-4.207-1.773-5.35-3.08-.7-.802-2.32-2.517-3.858-4.123a11.052 11.052 0 00-2.046 6.393A11.052 11.052 0 1012.948 1.136c-2.64.004-5.19.954-7.19 2.676zm8.71 7.552c-.515.126-.968.831-1.118 1.306-.038.115-.04.303.066.342.802.592 1.556 1.168 2.4 1.7.162-.393.746-.963 1.096-1.2zm-11.53 1.639c.812 1.898 5.798 7.17 12.06 2.695a2.07 2.07 0 00.114.715c.46 1.42 2.36 2.427 1.238 3.89-2.135 1.364-5 1.201-6.989.528-3.558-1.204-5.914-4.332-6.424-7.828zm13.782.7a.771.771 0 00-.065.049c-.004.003-.008.008-.011.008.003-.003.007-.008.01-.008.024-.015.044-.034.066-.048z"]}

function DepGraph(props: { groups: GraphGroup[]; title: string }) {
  const [hot, setHot] = createSignal<string | null>(null)
  const ROW_H = 22
  const CAT_GAP = 16
  const totalRows = () => props.groups.reduce((acc, g) => acc + g.items.length, 0)
  const height = () => totalRows() * ROW_H + props.groups.length * CAT_GAP + 24
  const W = 880
  const catX = 8
  const catW = 232
  const itemX = 284

  let yCursor = 12
  const layout = props.groups.map((group) => {
    const startY = yCursor
    const items = group.items.map((item, i) => {
      const y = startY + i * ROW_H + 11
      return { ...item, y }
    })
    const midY = startY + Math.max(11, ((group.items.length - 1) * ROW_H) / 2 + 11)
    yCursor += group.items.length * ROW_H + CAT_GAP
    return { group, items, startY, midY }
  })

  const dim = (title: string) => (hot() && hot() !== title ? 0.16 : 1)

  return (
    <div class="bio-graph-scroll">
      <svg class="bio-graph" viewBox={`0 0 ${W} ${height()}`} role="img" aria-label={props.title}>
        {layout.map(({ group, items, midY }) =>
          items.map((item) => (
            <path
              d={`M ${catX + catW} ${midY} C ${itemX - 46} ${midY}, ${itemX - 46} ${item.y}, ${itemX - 6} ${item.y}`}
              class="bio-graph-edge"
              opacity={dim(group.title)}
            />
          )),
        )}
        {layout.map(({ group, items, midY }) => (
          <>
            <g
              class="bio-graph-cat"
              opacity={dim(group.title)}
              onMouseEnter={() => setHot(group.title)}
              onMouseLeave={() => setHot(null)}
            >
              <rect x={catX} y={midY - catH(group.title) / 2} width={catW} height={catH(group.title)} rx={0} />
              {catLines(group.title).map((line, li) => (
                <text
                  x={catX + catW / 2}
                  y={midY + (li - (catLines(group.title).length - 1) / 2) * 15}
                  text-anchor="middle"
                  dominant-baseline="central"
                >
                  {line}
                </text>
              ))}
            </g>
            {items.map((item) => {
              const label = item.logo ? (
                <>
                  {ICON_PATHS[item.logo] ? (
                    ICON_PATHS[item.logo].map((d) => (
                      <path d={d} transform={`translate(${itemX} ${item.y - 9}) scale(0.75)`} fill="currentColor" />
                    ))
                  ) : (
                    <image href={LOGO(item.logo)} x={itemX} y={item.y - 9} width="18" height="18" />
                  )}
                  <text x={itemX + 24} y={item.y + 4}>
                    {item.label}
                  </text>
                </>
              ) : (
                <text x={itemX} y={item.y + 4}>
                  {item.label}
                </text>
              )
              return item.href ? (
                <g class="bio-graph-item" opacity={dim(group.title)}>
                  <a href={item.href} target="_blank" rel="noopener noreferrer">
                    {label}
                  </a>
                </g>
              ) : (
                <g class="bio-graph-item" opacity={dim(group.title)}>
                  {label}
                </g>
              )
            })}
          </>
        ))}
      </svg>
    </div>
  )
}

function LogoTree(props: { items: GraphItem[] }) {
  return (
    <ul class="bio-tree">
      <For each={props.items}>
        {(item) => (
          <li>
            <a class="bio-tree-link" href={item.href} target="_blank" rel="noopener noreferrer">
              <Show when={item.logo} fallback={<span class="bio-tree-dot" />}>
                <img class="bio-tree-logo" src={LOGO(item.logo!)} alt="" width="20" height="20" loading="lazy" />
              </Show>
              <span>{item.label}</span>
            </a>
          </li>
        )}
      </For>
    </ul>
  )
}

function BioFigure(props: { src: string; alt: string; caption?: string; wide?: boolean; tall?: boolean }) {
  return (
    <figure class={`bio-figure${props.wide ? ' bio-figure-wide' : ''}${props.tall ? ' bio-figure-tall' : ''}`}>
      <img src={props.src} alt={props.alt} loading="lazy" />
      <Show when={props.caption}>
        <figcaption>{props.caption}</figcaption>
      </Show>
    </figure>
  )
}

export function BioSections(props: { afterMusic?: JSX.Element; lang?: Lang }) {
  return (
    <>

      <section class="bio-section">
        <h2>[ hi, i'm d7tun6 ]</h2>
        <p>musician and programmer. i make noise, write code, and keep this archive online.</p>
        <p>i play keyboards (piano and synth) and guitar — keys first, then strings.</p>
        <div class="bio-photo-row">
          <BioFigure src={`${BIO_IMG}/dtun-avatar.jpg`} alt="d7tun6" caption="d7tun6" tall />
          <BioFigure src={`${BIO_IMG}/dtun-synth.jpg`} alt="synth setup" caption="synth corner" />
          <BioFigure src={`${BIO_IMG}/dtun-guitar.jpg`} alt="guitar" caption="guitar" />
        </div>
        <p>
          birthday: <strong>20 jan</strong>
        </p>
      </section>

      <section class="bio-section">
        <h2>[ i play in exethyl internet band from 2026 year ]</h2>
        <a
          class="bio-exethyl-link"
          href="https://exethyl.bandcamp.com/album/exethyl"
          target="_blank"
          rel="noopener noreferrer"
        >
          <BioFigure src={`${BIO_IMG}/exethyl.jpg`} alt="exethyl" caption="exethyl — click to open on bandcamp" />
        </a>
      </section>

      <section class="bio-section">
        <h2>[ operating systems ]</h2>
        <p>distros &amp; systems i use / used — click opens the official site:</p>
        <LogoTree items={OS_LIST} />
      </section>

      <section class="bio-section">
        <h2>[ programming languages ]</h2>
        <LogoTree items={LANG_LIST} />
      </section>

      <section class="bio-section">
        <h2>[ favorite artists ]</h2>
        <p>hover a category to trace its branch:</p>
        <DepGraph groups={ARTIST_GROUPS} title="favorite artists dependency graph" />
      </section>

      <section class="bio-section">
        <h2>[ software i use ]</h2>
        <DepGraph groups={SOFTWARE_GROUPS} title="software dependency graph" />
      </section>

      <section class="bio-section">
        <h2>[ projects ]</h2>
        <p>everything on my github — click opens the repo:</p>
        <ul class="bio-projects">
          <For each={PROJECTS}>
            {(project) => (
              <li>
                <Show when={project.img}>
                  <img class="bio-project-avatar" src={project.img} alt="" width="26" height="26" loading="lazy" />
                </Show>
                <a
                  href={
                    project.href?.startsWith('/')
                      ? `/${props.lang ?? 'en'}${project.href}`
                      : (project.href ?? `https://github.com/D7TUN6/${project.name}`)
                  }
                  target={project.href?.startsWith('/') ? undefined : '_blank'}
                  rel={project.href?.startsWith('/') ? undefined : 'noopener noreferrer'}
                >
                  {project.name}
                </a>
                <span> — {project.desc}</span>
              </li>
            )}
          </For>
        </ul>
      </section>

      <section class="bio-section">
        <h2>[ my music project: d7tun6 ]</h2>
        <div class="bio-music-block">
          <BioFigure src={`${BIO_IMG}/mus-avatar.jpg`} alt="d7tun6 music avatar" caption="d7tun6" />
          <div class="bio-platforms">
          <For each={PLATFORMS}>
            {(platform) => (
              <a class="bio-platform" href={platform.href} target="_blank" rel="noopener noreferrer">
                <Show when={platform.logo}>
                  <img src={LOGO(platform.logo!)} alt="" width="20" height="20" loading="lazy" />
                </Show>
                <span>{platform.label}</span>
              </a>
            )}
          </For>
          </div>
        </div>
        <h3>genres</h3>
        <ul class="bio-tree bio-genre-tree">
          <li>
            <span>d7tun6</span>
            <ul>
              <li>
                <span>electronic</span>
                <ul>
                  <li>trance</li>
                  <li>acid</li>
                  <li>techno</li>
                  <li>ambient</li>
                  <li>braindance</li>
                </ul>
              </li>
            </ul>
          </li>
        </ul>
      </section>

      {props.afterMusic}

      <section class="bio-section">
        <h2>[ devices ]</h2>
        <h3>phones</h3>
        <ul>
          <li>main: iphone 6s 128gb</li>
          <li>dumbphone: philips xenium x500</li>
          <li>dumbphone: sony ericsson k750i</li>
          <li>dumbphone: nokia 5800 xpressmusic</li>
        </ul>
        <BioFigure src={`${BIO_IMG}/phones.jpg`} alt="my phones" caption="the phone graveyard / daily drivers" />
        <h3>computers</h3>
        <p>
          <strong>desktop:</strong> asus tuf gaming x570-plus wifi, ryzen 5 2600, 16 gb ddr4 3200 mhz, r9 390 8 gb,
          nixos unstable
        </p>
        <BioFigure src={`${BIO_IMG}/desktop.png`} alt="desktop setup" caption="desktop" />
        <p>
          <strong>server:</strong> asus p8h67-m, i5-3470, 16 gb ddr3 1333 mhz, nixos unstable
        </p>
        <BioFigure src={`${BIO_IMG}/server.png`} alt="server" caption="the server that hosts this site" />
        <p>
          i daily drive a <strong>samtron 76bdf</strong> CRT — yes, an actual tube monitor, best viewed on it.
        </p>
        <BioFigure src={`${BIO_IMG}/samtron.jpg`} alt="samtron 76bdf CRT monitor" caption="samtron 76bdf — daily driver CRT" />
      </section>
    </>
  )
}

export function BioPage(props: { lang: Lang }) {
  void props.lang
  return (
    <article class="bio-page">
      <h1>bio</h1>
      <BioSections lang={props.lang} />
    </article>
  )
}
