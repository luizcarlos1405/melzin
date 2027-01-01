// The pages Melzin's server writes for stories: a story's frame, and the frame for a file that isn't
// a story file; and the addresses of the frames, a story's and a plain HTML page's (page-views.ts
// serves those). The canvas's own page is in canvas/server/page.ts.

import type { FrameState } from './frame-state.ts'

export const FRAME_PATH = '/__melzin/frame'
/** What names the story in the query of its frame (frameUrl). */
export const FRAME_PARAMS = ['file', 'story', 'theme']
export const INDEX_JSON_PATH = '/__melzin/index.json'

/**
 * A story's frame, by its file and export name, and the theme it shows in, if any:
 * `/__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned&theme=dark`.
 */
export function frameUrl(file: string, story: string, theme?: string): string {
  return `${FRAME_PATH}?file=${encodeQuery(file)}&story=${encodeQuery(story)}${theme === undefined ? '' : `&theme=${encodeQuery(theme)}`}`
}

/** The query a page's frame takes at the page's own address: its story, and its theme. Melzin's names, so as not to take the page's own. */
export const PAGE_STORY_PARAM = 'melzin-story'
export const PAGE_THEME_PARAM = 'melzin-theme'
export const PAGE_PARAMS = [PAGE_STORY_PARAM, PAGE_THEME_PARAM]

/**
 * A plain HTML page's frame, for one of its stories: the page at its own address, so its links to its
 * own files work as they do when it's served on its own, `/pages/landing.html?melzin-story=AsDesigned`.
 */
export function pageUrl(file: string, story: string, theme?: string): string {
  const query = `${PAGE_STORY_PARAM}=${encodeQuery(story)}${theme === undefined ? '' : `&${PAGE_THEME_PARAM}=${encodeQuery(theme)}`}`
  // A browser asks for the page's files from here, and Vite finds them with decodeURI, which leaves a %26 as it is
  return `/${encodeURI(file).replace(/[?#]/g, encodeURIComponent)}?${query}`
}

/** The story a frame's address shows, a story's frame (frameUrl) or a page's (pageUrl), and its theme; undefined for any other address. */
export function storyAt(address: string): { file: string; story: string; theme?: string } | undefined {
  const url = new URL(address, 'http://melzin.invalid')
  const params = url.searchParams
  const at = (file: string, story: string, theme: string | null) => (theme === null || theme === '' ? { file, story } : { file, story, theme })
  if (url.pathname === FRAME_PATH) return at(params.get('file') ?? '', params.get('story') ?? '', params.get('theme'))
  const story = params.get(PAGE_STORY_PARAM)
  if (story === null) return undefined
  let file: string
  try {
    file = decodeURIComponent(url.pathname)
  } catch {
    return undefined
  }
  return at(file.replace(/^\/+/, ''), story, params.get(PAGE_THEME_PARAM))
}

/** Encodes a query value, keeping `/` readable. */
function encodeQuery(value: string): string {
  return encodeURIComponent(value).replace(/%2F/gi, '/')
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)
}

/** JSON that's safe inside a <script>: with every `<` escaped, no `</script>` or `<!--` can end or bend it. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

export interface FramePage {
  title: string
  /** The inline script that runs first: the frozen clock and seeded randomness. */
  setup: string
  /** The frame module's URL. */
  module: string
  /** The theme it shows in: a value of an attribute on <html>, or of its class. */
  theme?: { attribute: string; value: string } | undefined
}

/**
 * A story's frame, in its theme from the start, before the story or the project's scripts run. Vite's
 * transformIndexHtml adds its client before it's served.
 */
export function frameHtml({ title, setup, module, theme }: FramePage): string {
  const themed = theme === undefined ? '' : ` ${theme.attribute}="${escapeHtml(theme.value)}"`
  return `<!doctype html>
<html lang="en"${themed} data-melzin-status="loading">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="data:,">
<script>${setup}</script>
<script type="module" src="${escapeHtml(module)}"></script>
</head>
<body>
<div id="melzin-root"></div>
</body>
</html>
`
}

/** A frame that can't show a story, with the reason where tools look for it. */
export function frameErrorHtml(message: string): string {
  const state: Pick<FrameState, 'status' | 'error' | 'errors' | 'events'> = { status: 'error', error: message, errors: [message], events: [] }
  return `<!doctype html>
<html lang="en" data-melzin-status="error">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>No such story</title>
<link rel="icon" href="data:,">
<script>window.__melzin = ${scriptJson(state)}</script>
<style>${PAGE_STYLE}</style>
</head>
<body>
<main><div class="problem" role="alert"><strong>This frame can't show a story</strong><pre>${escapeHtml(message)}</pre></div></main>
</body>
</html>
`
}

const PAGE_STYLE = `
:root { color-scheme: light dark; --paper: #fff8eb; --ink: #1c1007; --bark: #6b3410; --amber: #d97706; }
@media (prefers-color-scheme: dark) { :root { --paper: #1c1007; --ink: #fff3d6; --bark: #f59e0b; --amber: #f59e0b; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif; }
main { max-width: 760px; margin: 0 auto; padding: 32px 20px 64px; }
.problem { padding: 14px 16px; border: 1px solid var(--amber); border-radius: 10px; }
.problem strong { display: block; margin-bottom: 8px; color: var(--bark); }
.problem pre { margin: 0; white-space: pre-wrap; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
`
