// What every page shown in a frame of the canvas runs first, before its own scripts: the server puts
// it at the top of the page's <head>.
//
// It keeps the list of the files the page loads whole (the browser keeps the first 250), so that a
// picture of the page can say which files it's made of.
//
// And it shows the page in its frame's system mode, light or dark, when the frame's color-scheme says
// one: the canvas sets it for a design in light or dark, and the browser out of sight for the mode
// the canvas shows. Firefox does that itself, as CSS says; Chromium doesn't, so the probe turns the
// page's rules for prefers-color-scheme on or off, its matchMedia with them, and its `color-scheme:
// light dark` into that mode, which light-dark() follows. A page with no such frame can be given a
// mode (a story's frame in a light or dark theme, opened on its own).
//
// It brings along the focus a page that shares its tab keeps for itself (focus.ts).

import { focusScript } from './focus.ts'

/** The probe as a script's text, for the top of a page's <head>. `scheme`: its mode in no frame that says one. */
export function probeScript(scheme?: 'light' | 'dark'): string {
  return `${focusScript()}(${probe.toString()})(${JSON.stringify(scheme ?? '')});`
}

/** The probe as a <script> tag. */
export function probeTag(): string {
  return `<script>${probeScript()}</script>`
}

/** Puts the probe at the top of a page: just after <head>, else <html>, else <!doctype>, else first. */
export function withProbe(page: string): string {
  return atTop(page, probeTag())
}

/** Puts a tag at the top of a page, where it runs before anything else: just after <head>, else <html>, else <!doctype>, else first. */
export function atTop(page: string, tag: string): string {
  for (const pattern of [/<head\b[^>]*>/i, /<html\b[^>]*>/i, /<!doctype\b[^>]*>/i]) {
    const match = pattern.exec(page)
    if (match !== null) {
      const at = match.index + match[0].length
      return page.slice(0, at) + tag + page.slice(at)
    }
  }
  return tag + page
}

// Runs in the page, from its text alone: it can't use anything from this module.
function probe(given: string): void {
  try {
    performance.setResourceTimingBufferSize(100_000)
  } catch {
    // An older browser: the first 250
  }

  let scheme = given
  try {
    const framed = (window.frameElement as HTMLElement | null)?.style.colorScheme
    if (framed === 'light' || framed === 'dark') scheme = framed
  } catch {
    // Another site's frame
  }
  if (scheme !== 'light' && scheme !== 'dark') return

  // A media query with prefers-color-scheme as the mode says: always true or never
  const mentions = (media: string) => /prefers-color-scheme/i.test(media)
  const decide = (media: string) =>
    media.replace(/\(\s*prefers-color-scheme\s*(?::\s*([a-z-]+)\s*)?\)/gi, (_, value?: string) =>
      value === undefined || value.toLowerCase() === scheme ? '(width >= 0px)' : '(width < 0px)',
    )
  const both = (value: string) => /\blight\b/i.test(value) && /\bdark\b/i.test(value)
  /** Each stylesheet's rules looked at, by how many it had: one with more (an @import loaded) is looked at again. */
  const seen = new WeakMap<CSSStyleSheet, number>()

  const rules = (list: CSSRuleList) => {
    for (const rule of Array.from(list) as (CSSRule & { media?: MediaList; style?: CSSStyleDeclaration; styleSheet?: CSSStyleSheet | null; cssRules?: CSSRuleList })[]) {
      if (rule.media !== undefined && mentions(rule.media.mediaText)) rule.media.mediaText = decide(rule.media.mediaText)
      const style = rule.style
      if (style !== undefined && both(style.getPropertyValue('color-scheme'))) style.setProperty('color-scheme', scheme, style.getPropertyPriority('color-scheme'))
      if (rule.styleSheet) sheet(rule.styleSheet) // an @import's
      if (rule.cssRules !== undefined) rules(rule.cssRules) // @supports, @layer, nesting…
    }
  }
  const sheet = (each: CSSStyleSheet) => {
    try {
      if (seen.get(each) === each.cssRules.length) return
      seen.set(each, each.cssRules.length)
      rules(each.cssRules)
    } catch {
      // Another site's, which the page can use but not read
    }
  }
  // Every stylesheet the page has: a <style> whose text changes has a new one
  const all = () => {
    for (const element of document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[media], style[media]')) {
      if (mentions(element.media)) element.media = decide(element.media)
    }
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="color-scheme"]')) if (both(meta.content)) meta.content = scheme
    for (const each of Array.from(document.styleSheets)) sheet(each)
  }
  new MutationObserver(all).observe(document, { childList: true, subtree: true, characterData: true })
  document.addEventListener('load', all, true) // a <link>'s stylesheet, once it's there
  document.addEventListener('DOMContentLoaded', all)

  const matchMedia = window.matchMedia.bind(window)
  window.matchMedia = (query: string) => matchMedia(mentions(String(query)) ? decide(String(query)) : query)
}
