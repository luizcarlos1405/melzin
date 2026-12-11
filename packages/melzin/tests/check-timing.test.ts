// `melzin check` on stories that pass or fail by how time runs in their page: a play that waits for a
// transition out to end, text that shows once an animation ends, and a story that counts the frames its
// page draws and how far an animation moves. Each comes in a copy for every page the check loads at once,
// so that every window it loads them in has one: headless Chromium draws a page in a tab behind another
// less often, and its animations run late there (issue #26).

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rm } from 'node:fs/promises'
import { PICTURE_MAKERS } from '../src/canvas/server/makers.ts'
import type { CheckReport } from '../src/commands/check-report.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, chromium, makeProject, runCli } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const VIEWS: Record<string, string> = {
  // Its details slide out in 400 ms
  Outro: [
    '<script lang="ts">',
    "  import { slide } from 'svelte/transition'",
    '  let open = $state(true)',
    '</script>',
    '',
    '<button onclick={() => (open = !open)}>Toggle</button>',
    '{#if open}<p transition:slide={{ duration: 400 }}>Details</p>{/if}',
    '',
  ].join('\n'),
  // Its text shows once its entrance animation ends, and doesn't fit its box
  AnimEnd: [
    '<script lang="ts">',
    '  let shown = $state(false)',
    '</script>',
    '',
    '<div class="in" onanimationend={() => (shown = true)}>',
    '  {#if shown}<p class="cut">A sentence far too long for its narrow box</p>{:else}<p>…</p>{/if}',
    '</div>',
    '',
    '<style>',
    '  @keyframes appear { from { opacity: 0; } }',
    '  .in { animation: appear 400ms; }',
    '  .cut { width: 60px; height: 1.2em; overflow: hidden; white-space: nowrap; }',
    '</style>',
    '',
  ].join('\n'),
  // Spins for as long as it's shown
  Clock: [
    '<p class="spin">Spinning</p>',
    '',
    '<style>',
    '  @keyframes spin { to { rotate: 1turn; } }',
    '  .spin { width: 80px; animation: spin 1s linear infinite; }',
    '</style>',
    '',
  ].join('\n'),
}

const STORIES: Record<string, string> = {
  Outro: [
    'export const Default = {',
    '  play: async ({ canvas, userEvent }: any) => {',
    "    await userEvent.click(canvas.getByRole('button'))",
    '    await new Promise((resolve) => setTimeout(resolve, 900))',
    "    if (canvas.queryByText('Details') !== null) throw new Error('the details are still there 900 ms after a slide of 400 ms')",
    '  },',
    '}',
    '',
  ].join('\n'),
  AnimEnd: 'export const Default = {}\n',
  // In half a second, 30 frames at 60 a second, and the spin as far on, but for the frame it's drawn at.
  // In a tab behind another, as few as 3 frames, and the spin 167 ms on in 467.
  Clock: [
    'export const Default = {',
    '  play: async ({ canvasElement }: any) => {',
    "    const spin = canvasElement.querySelector('.spin').getAnimations()[0]",
    '    let frames = 0',
    '    const start = performance.now()',
    '    const from = Number(spin.currentTime)',
    '    await new Promise<void>((resolve) => {',
    '      const count = () => {',
    '        frames++',
    '        if (performance.now() - start < 500) requestAnimationFrame(count)',
    '        else resolve()',
    '      }',
    '      requestAnimationFrame(count)',
    '    })',
    '    const took = Math.round(performance.now() - start)',
    '    const moved = Math.round(Number(spin.currentTime) - from)',
    '    if (frames < 20 || moved < took - 100) throw new Error(`in ${took} ms, ${frames} frames drawn, and the spin ${moved} ms on`)',
    '  },',
    '}',
    '',
  ].join('\n'),
}

describe.skipIf(BROWSER_PATH === undefined)('melzin check, with a page in every tab at once', () => {
  let root: string
  let server: MelzinServer
  /** How each copy of a view's story came out: 'pass', or its problems' kinds and messages. */
  let results: Map<string, string[]>

  beforeAll(async () => {
    const files: Record<string, string> = { 'melzin.config.js': 'export default { sizes: { tablet: false, desktop: false } }\n' }
    for (const [view, source] of Object.entries(VIEWS)) {
      files[`src/${view}.svelte`] = source
      for (let copy = 0; copy < PICTURE_MAKERS; copy++) files[`stories/${view}${copy}.stories.ts`] = `import View from '../src/${view}.svelte'\n\nexport default { component: View }\n\n${STORIES[view]}`
    }
    root = await makeProject(files)
    server = await startServer({ root, port: 0, logLevel: 'silent', browser: chromium() })
    const { out } = await runCli(['check', '--json', '--port', new URL(server.url).port], { cwd: root })
    results = new Map()
    for (const { file, problems } of (JSON.parse(out) as CheckReport).stories) {
      const view = file.replace(/^stories\/(\D+)\d+\.stories\.ts$/, '$1')
      const failing = problems.filter((problem) => problem.level !== 'note').map((problem) => [problem.kind, 'message' in problem ? String(problem.message).split('\n')[0] : ''].join(' ').trim())
      results.set(view, [...(results.get(view) ?? []), failing.length === 0 ? 'pass' : failing.join(', ')])
    }
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('a play that waits for a transition to end sees it ended', () => {
    expect(results.get('Outro')).toEqual(Array(PICTURE_MAKERS).fill('pass'))
  })

  test('text that shows once an animation ends is there to be checked', () => {
    expect(results.get('AnimEnd')).toEqual(Array(PICTURE_MAKERS).fill('cut'))
  })

  test('each page draws its frames, and its animations run, on time', () => {
    expect(results.get('Clock')).toEqual(Array(PICTURE_MAKERS).fill('pass'))
  })
})
