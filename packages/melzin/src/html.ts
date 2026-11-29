// The pages Melzin's server writes: a story's frame, the frame for a file that isn't a story file,
// and the index of every story (until the canvas replaces it).

import type { FrameState } from './frame-state.ts'
import type { StoryFile } from './stories.ts'

export const FRAME_PATH = '/__melzin/frame'
export const INDEX_JSON_PATH = '/__melzin/index.json'

/** A story's frame, by its file and export name: `/__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned`. */
export function frameUrl(file: string, story: string): string {
  return `${FRAME_PATH}?file=${encodeQuery(file)}&story=${encodeQuery(story)}`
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
}

/** A story's frame. Vite's transformIndexHtml adds its client before it's served. */
export function frameHtml({ title, setup, module }: FramePage): string {
  return `<!doctype html>
<html lang="en" data-melzin-status="loading">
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

export interface IndexPage {
  project: string
  version: string
  files: StoryFile[]
  /** The preview file, from the root, if there is one. */
  preview?: string
  meteor: boolean
}

/** Every story file and its stories, each a link to its frame. */
export function indexHtml({ project, version, files, preview, meteor }: IndexPage): string {
  const count = files.reduce((total, file) => total + file.stories.length, 0)
  const notes = [
    preview === undefined
      ? 'There’s no preview file, so frames get no global styles: create <code>melzin.preview.ts</code> and import them there.'
      : `Frames load <code>${escapeHtml(preview)}</code> first.`,
    ...(meteor ? ['A Meteor app: <code>/imports/…</code> and <code>public/</code> work as in the app.'] : []),
  ]
  const sections = files.map((file) => {
    const stories = file.stories.map((story) => `<li><a href="${escapeHtml(frameUrl(story.file, story.story))}">${escapeHtml(story.name)}</a></li>`).join('')
    const problems = file.problems.map((problem) => `<li>${escapeHtml(problem)}</li>`).join('')
    return `<section>
<h2>${escapeHtml(file.title)}</h2>
<p class="file">${escapeHtml(file.file)}</p>
${stories ? `<ul class="stories">${stories}</ul>` : ''}
${problems ? `<ul class="problems">${problems}</ul>` : ''}
</section>`
  })
  const empty = files.length === 0 ? '<p class="empty">No story files yet. Melzin looks for <code>*.stories.ts</code> and <code>*.stories.js</code> files.</p>' : ''
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(project)} · Melzin</title>
<style>${PAGE_STYLE}</style>
</head>
<body>
<main>
<header>
<h1>${escapeHtml(project)}</h1>
<p>${count} ${count === 1 ? 'story' : 'stories'} in ${files.length} ${files.length === 1 ? 'file' : 'files'}, each in a frame of its own. Melzin ${escapeHtml(version)}.</p>
${notes.map((note) => `<p class="note">${note}</p>`).join('\n')}
</header>
${empty}
${sections.join('\n')}
</main>
</body>
</html>
`
}

const PAGE_STYLE = `
:root { color-scheme: light dark; --paper: #fff8eb; --ink: #1c1007; --bark: #6b3410; --amber: #d97706; --line: #f1dcb4; --muted: #7a5a3c; }
@media (prefers-color-scheme: dark) { :root { --paper: #1c1007; --ink: #fff3d6; --bark: #f59e0b; --amber: #f59e0b; --line: #3d2a17; --muted: #c9a97f; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif; }
main { max-width: 760px; margin: 0 auto; padding: 32px 20px 64px; }
h1 { margin: 0 0 4px; font-size: 26px; color: var(--bark); }
h2 { margin: 0; font-size: 17px; }
header { margin-bottom: 28px; }
header p { margin: 4px 0; }
.note, .file, .empty { color: var(--muted); }
.file { margin: 0 0 8px; font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; }
section { padding: 16px 0; border-top: 1px solid var(--line); }
ul { margin: 0; padding: 0; list-style: none; }
.stories { display: flex; flex-wrap: wrap; gap: 6px; }
.stories a { display: inline-block; padding: 4px 10px; border: 1px solid var(--line); border-radius: 999px; color: inherit; text-decoration: none; }
.stories a:hover, .stories a:focus-visible { border-color: var(--amber); color: var(--bark); }
.problems { margin-top: 8px; color: var(--amber); }
.problems li::before { content: '⚠ '; }
code { font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; }
.problem { padding: 14px 16px; border: 1px solid var(--amber); border-radius: 10px; }
.problem strong { display: block; margin-bottom: 8px; color: var(--bark); }
.problem pre { margin: 0; white-space: pre-wrap; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
`
