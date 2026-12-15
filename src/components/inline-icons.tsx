import type { JSX } from 'solid-js'

type IconProps = { class?: string } & JSX.GSVGAttributes<SVGSVGElement>

const svgDefaults = {
  xmlns: 'http://www.w3.org/2000/svg',
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
} as const

// Static inline replacement for the single SSR-visible lucide-solid icon
// (the settings gear in the top controls). lucide renders icons through
// `<Dynamic component="path" …/>`; during `hydrate()` Solid hits its strict
// string-dynamic path (`getNextElement()` with no template fallback) and
// throws `TypeError: e is not a function` whenever the hydration keys drift,
// which aborts the WHOLE hydration walk — freezing every effect below the
// header (system status, github, feed, production status all stay empty).
// Keep any lucide usage client-only; for SSR pages render statically.
export function SettingsIcon(props: IconProps) {
  return (
    <svg
      {...svgDefaults}
      {...props}
      class={`lucide lucide-settings lucide-icon${props.class ? ` ${props.class}` : ''}`}
    >
      <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

export function PlayIcon(props: IconProps) {
  return (
    <svg {...svgDefaults} {...props} class={`lucide lucide-play lucide-icon${props.class ? ` ${props.class}` : ''}`}>
      <path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" />
    </svg>
  )
}

export function PauseIcon(props: IconProps) {
  return (
    <svg {...svgDefaults} {...props} class={`lucide lucide-pause lucide-icon${props.class ? ` ${props.class}` : ''}`}>
      <rect x="14" y="3" width="5" height="18" rx="1" />
      <rect x="5" y="3" width="5" height="18" rx="1" />
    </svg>
  )
}

export function SkipBackIcon(props: IconProps) {
  return (
    <svg
      {...svgDefaults}
      {...props}
      class={`lucide lucide-skip-back lucide-icon${props.class ? ` ${props.class}` : ''}`}
    >
      <path d="M17.971 4.285A2 2 0 0 1 21 6v12a2 2 0 0 1-3.029 1.715l-9.997-5.998a2 2 0 0 1-.003-3.432z" />
      <path d="M3 20V4" />
    </svg>
  )
}

export function SkipForwardIcon(props: IconProps) {
  return (
    <svg
      {...svgDefaults}
      {...props}
      class={`lucide lucide-skip-forward lucide-icon${props.class ? ` ${props.class}` : ''}`}
    >
      <path d="M21 4v16" />
      <path d="M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z" />
    </svg>
  )
}
