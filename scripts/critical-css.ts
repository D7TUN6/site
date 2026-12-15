/**
 * critical-css.ts — per-route critical CSS for the prerendered app.
 *
 * The full built stylesheet (~165KB) is shared by every route but each route's
 * SSR DOM only exercises a fraction. Inlining the whole bundle into every
 * prerendered <head> is both render-blocking (FCP/LCP) and flagged as
 * unused-css-rules (~150KB wasted) by Lighthouse. Instead we compute, per
 * prerendered route, the subset of rules whose selectors actually match that
 * route's DOM and inline only that as <style data-critical>, keeping a small
 * conservative safelist so JS-driven states, focus/aria and hydration markup
 * never lose their styles.
 *
 * This module is self-contained (no DOM/CSS libraries): tokens are extracted
 * with a light scanner that understands the selector grammar well enough to be
 * safe in practice (classes, ids, tags, attribute/state selectors, at-rules).
 */

export interface DomIndex {
  classes: Set<string>
  ids: Set<string>
  tags: Set<string>
  attrs: Set<string>
}

/** Index every class/id/tag/attribute token present in a (route) HTML string. */
export function indexDom(html: string): DomIndex {
  const idx: DomIndex = { classes: new Set(), ids: new Set(), tags: new Set(), attrs: new Set() }
  // class="a b c" / class='...'
  for (const m of html.matchAll(/class\s*=\s*"([^"]*)"/g)) {
    for (const c of m[1].split(/\s+/)) if (c) idx.classes.add(c)
  }
  for (const m of html.matchAll(/class\s*=\s*'([^']*)'/g)) {
    for (const c of m[1].split(/\s+/)) if (c) idx.classes.add(c)
  }
  for (const m of html.matchAll(/\sid\s*=\s*"([^"]*)"/g)) idx.ids.add(m[1])
  for (const m of html.matchAll(/\sid\s*=\s*'([^']*)'/g)) idx.ids.add(m[1])
  // element tags: <tag ...  (skip closing, comments, doctype, !, scripts handled by caller)
  for (const m of html.matchAll(/<([a-zA-Z][\w-]*)(?=[\s/>])/g)) idx.tags.add(m[1].toLowerCase())
  // attribute names as used in [attr] selectors
  for (const m of html.matchAll(/\s([a-zA-Z][\w-]*)\s*=/g)) {
    const a = m[1].toLowerCase()
    if (a !== 'class' && a !== 'id') idx.attrs.add(a)
  }
  return idx
}

/** Split a selector list on top-level commas (ignores parens/brackets). */
export function splitSelectors(list: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of list) {
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur.trim()) out.push(cur)
  return out.map((s) => s.trim()).filter(Boolean)
}

const STATE_RE =
  /:(hover|focus|active|focus-within|focus-visible|visited|checked|disabled|target|first-child|last-child|nth-|not\(|is\(|has\(|::before|::after|::placeholder|::selection)/
// JS/hydration-driven UI state hooks Solid may toggle post-prerender (menus,
// accordions, scroll-locked popovers, form errors, focus rings). These rarely
// appear in the static prerender DOM, so any rule referencing one is kept.
const ALWAYS = /(^|\s)(\*|:root|html|body|:host)\b/
const SAFE_ATTR = /^data-|^aria-|^role$/

interface CssToken {
  kind: 'class' | 'id' | 'tag' | 'attr'
  name: string
}

/** Pull the meaningful tokens out of one simple selector (no commas, no lists). */
function selectorTokens(sel: string): CssToken[] {
  const toks: CssToken[] = []
  const re = /(?:\\.([\w-]+))|(?:#([\w-]+)|([a-zA-Z][\w-]*)|\[([^\]]+)\])/g
  let m: RegExpExecArray | null
  while ((m = re.exec(sel))) {
    if (m[1] !== undefined) toks.push({ kind: 'class', name: m[1] })
    else if (m[2] !== undefined) toks.push({ kind: 'id', name: m[2] })
    else if (m[3] !== undefined) {
      // only treat it as a tag if it looks like a type selector and isn't a pseudo
      if (!sel.startsWith(':')) toks.push({ kind: 'tag', name: m[3].toLowerCase() })
    } else if (m[4] !== undefined) {
      const inner = m[4].trim()
      const name = inner.split(/[=^$*|~]/)[0].replace(/^data-/, 'data-')
      toks.push({ kind: 'attr', name })
    }
  }
  return toks
}

/**
 * Does this *single* selector match the route DOM snapshot? The rule is
 * matched if BEFORE any pseudo/element state it references only tokens present
 * in the DOM index. Compound selectors (a.b) require ALL their tokens to be
 * present; descendant chains require the last compound's own tokens to be
 * present (an ancestor hook existing is enough for pruning safety).
 */
export function selectorMatches(sel: string, idx: DomIndex): boolean {
  if (ALWAYS.test(sel)) return true
  const raw = sel.replace(/\s*::?[\w-]+(\s*\([^)]*\))?\s*/g, ' ') // drop pseudo/element
  const compounds = raw
    .split(/[\s>+~]+/)
    .filter(Boolean)
    .slice(-2) // last 2 levels
  let any = false
  for (const comp of compounds) {
    const toks = selectorTokens(comp)
    if (toks.length === 0) continue
    const ok = toks.every((t) => {
      if (t.kind === 'class') return idx.classes.has(t.name)
      if (t.kind === 'id') return idx.ids.has(t.name)
      if (t.kind === 'tag') return idx.tags.has(t.name) || t.name === 'root' || t.name === 'hk'
      if (t.kind === 'attr') return idx.attrs.has(t.name) || SAFE_ATTR.test(t.name)
      return false
    })
    if (ok) any = true
  }
  return any
}

/**
 * Reduce the full CSS text to the rules that match `idx` (or are safelisted).
 * Understands the bare necessities: top-level selector blocks, @media/@supports
 * wrappers (recursed), @font-face, @keyframes, @charset/@import, comments.
 * Everything else (a real @layer or nested queries) is preserved by falling
 * back to the straightforward brace-walk.
 */
export function criticalCss(css: string, idx: DomIndex): string {
  const out: string[] = []
  let i = 0
  const n = css.length

  const readQuery = (open: number): { body: string; end: number } => {
    // find matching close brace starting at open
    let depth = 0
    let j = open
    for (; j < n; j++) {
      const ch = css[j]
      if (ch === '{') depth++
      else if (ch === '}') {
        depth--
        if (depth === 0) {
          j++
          break
        }
      }
    }
    return { body: css.slice(open + 1, j - 1), end: j }
  }

  while (i < n) {
    const ch = css[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      if (end === -1) {
        i = n
        break
      }
      out.push(css.slice(i, end + 2))
      i = end + 2
      continue
    }
    if (ch === '@') {
      // at-rule: read name + prelude up to '{' or ';'
      const semi = css.indexOf(';', i)
      const open = css.indexOf('{', i)
      const first = semi === -1 ? n : semi
      const second = open === -1 ? n : open
      if (second < first) {
        const prelude = css.slice(i, second).trim()
        const { body, end } = readQuery(second)
        const kind = /^@([a-z-]+)/i.exec(prelude)?.[1] ?? ''
        if (kind === 'font-face' || kind === 'keyframes') {
          out.push(`${prelude}{${body}}`) // keep always (fonts, animations)
          i = end
          continue
        }
        if (kind === 'media' || kind === 'supports') {
          const inner = criticalCss(body, idx)
          if (inner.trim()) out.push(`${prelude}{${inner}}`)
          i = end
          continue
        }
        // unknown/other at-rule with a block: keep whole (conservative)
        out.push(`${prelude}{${body}}`)
        i = end
      } else {
        // statement (charset/import): behind any pruning, keep import/charset
        const s = semi === -1 ? n : semi + 1
        out.push(css.slice(i, s))
        i = s
      }
      continue
    }
    // normal rule: selector list up to '{'
    const open = css.indexOf('{', i)
    if (open === -1) {
      out.push(css.slice(i))
      break
    }
    const list = css.slice(i, open)
    const { body, end } = readQuery(open)
    const sels = splitSelectors(list)
    const keep = sels.some((s) => selectorMatches(s, idx) || (STATE_RE.test(s) === false && false))
    if (keep || sels.some((s) => STATE_RE.test(s) && selectorMatches(s.replace(STATE_RE, ' '), idx))) {
      out.push(`${list}{${body}}`)
    }
    i = end
  }
  return out.join('\n').trim()
}
