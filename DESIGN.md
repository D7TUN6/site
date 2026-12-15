# Design Direction

This site is a personal Amiga/CRT terminal archive: a musician's discography, code activity, and system status rendered as a live machine readout. The look is intentional, not a neutral app shell. New pages should extend the readout, not replace it with a card grid.

## Identity

- **Subject:** D7TUN6 // underground electronic musician and programmer.
- **Metaphor:** an Amiga-era terminal that also happens to be a web archive. Bracketed labels, ASCII rules, lowercase status lines, and live telemetry carry the metaphor.
- **Voice:** terse terminal copy. Use `//` as a separator, `>` for prompts, and lowercase for section labels. Avoid marketing language and decorative arrows.
- **Recognition test:** swapping the logo for a generic mark should break the page. The layout, type, and data readouts should still read as D7TUN6.

## Palette

| Role | Dark | Light | Reason |
|------|------|-------|--------|
| Background | `#07070c` | `#d7d7d9` | Near-black CRT glass; paper-grey daylight mode. |
| Text | `rgba(246, 246, 255, 0.94)` | `rgba(10, 10, 14, 0.92)` | High-contrast phosphor / ink. |
| Muted | `rgba(246, 246, 255, 0.72)` | `rgba(10, 10, 14, 0.68)` | Secondary readouts without losing AA contrast. |
| Accent | `#b7a6ff` | `#2a3199` | Lavender phosphor in the dark; a deeper blue-violet for small text in daylight. |
| Hot accent | `#b881c8` | `#6b2f82` | Focus, hover, and active states. Darkened in light mode to keep AA. |
| Fog / metadata | `#9d95c8` | `#4046a0` | Dates, uptime, and footer copy. Solid colours replace low-alpha text so contrast is predictable. |
| OK / warning / danger | `#5ee08a` / `#ffd400` / `#ff2d55` | `#0a7a34` / `#b38f00` / `#c0002d` | Functional status only; never decorative. |

One accent family. Semantic colours are reserved for system state. Do not add a second decorative hue.

## Type

- **Family:** AmigaTopaz with a monospace fallback. It is a pixel face chosen for the Amiga/terminal character.
- **Root:** `html { font-size: 100% }` so the browser default is the baseline. The old 60% root made body text 9.6px.
- **Scale:** rem tokens in 1/16 increments where possible, so AmigaTopaz lands on integer pixels at a 16px root. Body text is 16px; metadata floors at 10px; headings run 19–51px.
- **Case:** interface text is lowercase by default. `body` carries
  `text-transform: lowercase`; uppercase is reserved for deliberate labels and
  data readouts such as disk types, language codes and avatar initials. Typed
  form values and code blocks keep their literal case. There is no normal
  sentence case in the UI.
- **Line length:** prose is capped by the content column, not by a fixed `ch` width. Terminal output may scroll horizontally when the ASCII box is wider than the viewport.

## Layout

- **Desktop:** a fixed control strip top-right, a pixel logo, a wrapped nav row, then a dashboard of content-driven blocks. The home grid mixes system, player, GitHub, feed, discography, dotfiles, and production data; it is not an even card grid.
- **Mobile:** the nav wraps instead of hiding behind a horizontal scroller. Controls and repeated rows keep a 44px minimum hit area.
- **Borders:** 1px hard rules, square corners, and inset pixel shadows. Rounded pills are reserved for the player knob and the status dot.
- **Density:** spacing and rules create density; tiny type does not. Do not shrink below the 10px metadata floor.
- **Badges:** 88x31 badges are real links. Never replace them with generic status capsules. The artwork is transparent at the corners, so it sits directly on the page background: no backing fill, border or frame around the image.

## Motion and Effects

- **CRT layers:** scanlines, aperture-grille triads, vignette, a rolling scan bar, and luminance breathing are the identity. They are implemented as fixed compositor layers and can be switched off.
- **No global text bloom.** Text renders clean by default. Glow is limited to focus rings, hover/status accents, and the player progress fill.
- **No endless logo float.** The logo has no idle animation. Hover scale is an affordance, not decoration.
- **Glass:** `--glass-blur` is `none` across the site. The only backdrop blur is `--glass-blur-modal`, used by the settings panel. Cards and nav use flat translucent tints.
- **Reduced motion:** `prefers-reduced-motion` stops the CRT animation and hover transitions.
- **Effects toggle:** the settings switch removes the CRT layers and the settings-panel blur. It is not a second theme.

## Accessibility

- **Contrast:** normal text meets WCAG AA 4.5:1 in both themes. Fog metadata and the light accent were raised to solid colours for this reason.
- **Targets:** nav links, control buttons, the settings gear, feed/commit/discography rows, player buttons, and release actions have a 44px minimum hit area.
- **Headings:** one H1 per page. The logo is a link, not a heading. Bio and release notes use sequential H2/H3 levels.
- **Keyboard:** sliders use `role="slider"`, `tabIndex={0}`, an accessible name, `aria-valuetext`, and Arrow/Home/End seek controls. Focus is always visible.
- **Low-vision mode:** `html.a11y-on` raises the root to 110%, removes blur and CRT effects, solidifies surfaces, and underlines links.

## Dials

- **ENERGY:** 4/5. dense live data, but every block has a job.
- **RHYTHM:** 3/5. varied content modules, not identical cards.
- **MOTION:** 2/5. CRT ambience only; no idle UI animation.
- **DENSITY:** 4/5. compact readouts with readable type.
- **GLOW:** 1/5. focus and status accents only.

## Rules for new work

1. Keep the terminal/Amiga frame. Use brackets, ASCII rules, and lowercase labels before adding a new component style.
2. Use the existing palette and type tokens. Do not introduce a new accent, gradient, or font.
3. Use flat translucent surfaces. Do not add backdrop blur outside the settings panel.
4. Keep body text at the root scale. If a label feels too large, change the layout, not the root.
5. Every interactive element must be reachable by keyboard and show focus.
6. Every animation needs a reason and a reduced-motion path. Idle decoration is not a reason.
7. Write copy in the site voice: short, lowercase, `//` separators, no marketing verbs.
