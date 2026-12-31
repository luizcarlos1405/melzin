// What `melzin` says when its server has started: where it is, what it found, and what's wrong. The
// command loads it with the server, so a command like `melzin state` loads neither.

import { display } from './config.ts'
import { placeIn } from './explore.ts'
import { VERSION } from './package.ts'
import type { MelzinServer, Themes } from './server.ts'
import { htmlDesigns } from './sources/html.ts'

/** What the server says when it starts: where it is, what it found, and what's wrong. */
export function banner(server: MelzinServer): string {
  const { config, index } = server
  const isCurrent = ({ file }: { file: string }) => placeIn(file) === undefined
  const files = index.storyFiles().filter(isCurrent)
  const stories = files.reduce((total, file) => total + file.stories.length, 0)
  // The views the config's views names that show with no stories file
  const views = index.files().filter(isCurrent).length - files.length
  const directions = [...new Set(index.files().flatMap(({ file }) => placeIn(file)?.direction ?? []))].sort()
  const lines = [
    `Melzin ${VERSION}, with Svelte ${server.svelteVersion}`,
    `  ${stories} ${stories === 1 ? 'story' : 'stories'} in ${files.length} ${files.length === 1 ? 'file' : 'files'}`,
  ]
  if (views > 0) lines.push(`  ${views} ${views === 1 ? 'view' : 'views'} with no stories file, each as its own AsDesigned`)
  if (directions.length > 0) lines.push(`  ${directions.length} ${directions.length === 1 ? 'direction' : 'directions'} in explore/: ${directions.join(', ')}`)
  const html = config.html.length === 0 ? undefined : htmlDesigns(config.root, config.html, new Set(), (file) => index.get(file)?.view === 'page')
  if (html !== undefined) {
    const folders = config.html.map((folder) => `${display(config.root, folder)}/`).join(', ')
    lines.push(`  ${html.designs.length} HTML ${html.designs.length === 1 ? 'design' : 'designs'} in ${folders}`)
  }
  lines.push(
    config.preview === undefined
      ? '  no preview file, so frames get no global styles: import them in melzin.preview.ts'
      : `  preview file: ${display(config.root, config.preview)}`,
  )
  if (config.configFile !== undefined) lines.push(`  config: ${display(config.root, config.configFile)}`)
  if (config.meteor) lines.push('  a Meteor app: /imports/… and public/ work as in the app')
  if (config.viteConfig !== false) lines.push(`  with the app's Vite config${typeof config.viteConfig === 'string' ? `: ${display(config.root, config.viteConfig)}` : ''}`)
  if (index.files().length > 0) lines.push(`  sizes: ${config.sizes.map((size) => size.name).join(', ')}`, `  themes: ${themesLine(server.themes())}`)
  const problems = [...server.problems().map((problem) => `${problem.file}: ${problem.message}`), ...(html?.problems ?? [])]
  if (problems.length > 0) {
    lines.push('', 'Problems:')
    for (const problem of problems) lines.push(`  ${problem}`)
  }
  lines.push('', `  ${server.url}`)
  return lines.join('\n')
}

/** The banner's word on the themes: which, and where they come from. */
function themesLine(themes: Themes): string {
  if (themes.from === 'off') return 'none, as the config says'
  if (themes.values.length === 0) return 'none found in the CSS the preview file loads'
  const values = themes.values.join(', ')
  if (themes.from === 'config') return `${values}, as the config says`
  return themes.sources.length === 0 ? values : `${values}, found in ${themes.sources.join(', ')}`
}
