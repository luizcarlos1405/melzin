// The catalog as text: what `melzin catalog` prints, a few lines for each stylesheet and view, under
// 100 columns. Docs are cut to their first sentence, and a long list to its first 200 items: --json
// has the rest. Pure.

import type { PropInfo } from '../analyzer/types.ts'
import { COLUMNS, count, list, wrap } from '../commands/text.ts'
import { iconsFolder } from './icons.ts'
import type { Catalog, CatalogView, Icons, Stylesheet } from './types.ts'

/** A list's items shown at most; the rest are counted. */
const MOST_ITEMS = 200
/** Views named at most where a list names them; more are counted. */
const MOST_NAMED = 3

export function formatCatalog(catalog: Catalog): string {
  const lines: string[] = []
  const stories = catalog.stories === 0 ? 'no stories yet' : `${count(catalog.stories, 'story', 'stories')} of ${count(catalog.views.length, 'view')}`
  lines.push(`${catalog.project}: ${stories}. Paths are from the project's root.`)

  lines.push('', sizesLine(catalog), ...themesLines(catalog))
  lines.push('', ...stylesheetLines(catalog))
  lines.push('', ...viewLines(catalog.views))
  lines.push('', ...iconLines(catalog.icons))
  if (catalog.problems.length > 0) {
    lines.push('', 'Problems')
    for (const problem of catalog.problems) lines.push(wrap(`  ${problem.file}: ${problem.message}`, COLUMNS, '    '))
  }
  return `${lines.join('\n')}\n`
}

function sizesLine(catalog: Catalog): string {
  if (catalog.sizes.length === 0) return 'Sizes: none, as no story shows yet'
  return wrap(`Sizes: ${catalog.sizes.map((size) => `${size.name} ${size.width} × ${size.height}`).join(', ')}`, COLUMNS, '  ')
}

function themesLines(catalog: Catalog): string[] {
  const { attribute, values, from, sources, problem } = catalog.themes
  const on = attribute === 'class' ? 'as a class on <html>' : `as ${attribute} on <html>`
  let line: string
  if (from === 'off') line = 'Themes: off, as the config says'
  else if (values.length === 0) line = catalog.preview === null ? 'Themes: none, as there is no preview file to load CSS' : 'Themes: none (none found in the CSS the preview file loads)'
  else if (from === 'config') line = `Themes: ${list(values)}, ${on} (named in the config)`
  else line = `Themes: ${list(values)}, ${on} (found in ${list(sources)})`
  const lines = [wrap(line, COLUMNS, '  ')]
  if (problem !== undefined) lines.push(wrap(`  Some of the CSS couldn't be read: ${problem}`, COLUMNS, '    '))
  return lines
}

function stylesheetLines(catalog: Catalog): string[] {
  if (catalog.preview === null) return ['Global styles: none, as there is no preview file to load them (melzin.preview.ts)']
  if (catalog.stylesheets.length === 0) return [`Global styles: none (${catalog.preview} loads no CSS)`]
  const lines = [`Global styles (${catalog.preview} loads them)`]
  for (const sheet of catalog.stylesheets) lines.push(...stylesheet(sheet))
  return lines
}

function stylesheet(sheet: Stylesheet): string[] {
  if (sheet.package !== undefined) return [`  ${sheet.file}, from the package ${sheet.package}: not read`]
  if (sheet.problem !== undefined) return [wrap(`  ${sheet.file}: it couldn't be read: ${sheet.problem}`, COLUMNS, '    ')]
  const lines = [`  ${sheet.file}`]
  const groups = new Map<string, { name: string; value: string }[]>()
  for (const variable of sheet.variables) {
    let group = groups.get(variable.where)
    if (group === undefined) groups.set(variable.where, (group = []))
    group.push(variable)
  }
  // Room for a declaration on a line of its own, under its selector
  for (const [where, variables] of groups) lines.push(...wrapItems(`    ${where} {`, declarations(variables, COLUMNS - 6), '}'))
  if (sheet.classes.length > 0) lines.push(...wrapItems('    classes', sheet.classes.map((name) => `.${name}`)))
  if (sheet.keyframes.length > 0) lines.push(...wrapItems('    @keyframes', commas(sheet.keyframes)))
  if (sheet.fonts.length > 0) lines.push(...wrapItems('    @font-face', commas(sheet.fonts)))
  if (sheet.imports.length > 0) lines.push(...wrapItems('    imports', commas(sheet.imports)))
  return lines
}

/**
 * The variables as declarations, each fitting in a line of `room` columns. A numbered scale, three or
 * more in a row like --brand-50 to --brand-950, is one: `--brand-{50,100,…,950}: first to last;`.
 */
export function declarations(variables: readonly { name: string; value: string }[], room: number): string[] {
  const items: string[] = []
  for (let at = 0; at < variables.length; ) {
    const scale = scaleAt(variables, at)
    if (scale === undefined) {
      items.push(declaration(variables[at]!.name, variables[at]!.value, room))
      at++
      continue
    }
    const first = variables[at]!.value
    const last = variables[at + scale.steps.length - 1]!.value
    const name = `${scale.prefix}{${scale.steps.join(',')}}`
    const range = first === last ? first : `${first} to ${last}`
    // When the range doesn't fit, the kind of value: oklch(…)
    const kind = /^[\w-]+\(/.exec(first)?.[0]
    items.push(declaration(name, name.length + range.length + 3 > room && kind !== undefined ? `${kind}…)` : range, room))
    at += scale.steps.length
  }
  return items
}

/** The numbered scale that starts at `at`: its names' prefix, and their numbers. */
function scaleAt(variables: readonly { name: string }[], at: number): { prefix: string; steps: string[] } | undefined {
  const NUMBERED = /^(.*\D)(\d+)$/
  const prefix = NUMBERED.exec(variables[at]!.name)?.[1]
  if (prefix === undefined) return undefined
  const steps: string[] = []
  for (let each = at; each < variables.length; each++) {
    const match = NUMBERED.exec(variables[each]!.name)
    if (match?.[1] !== prefix) break
    steps.push(match[2]!)
  }
  return steps.length >= 3 ? { prefix, steps } : undefined
}

/** `--name: value;`, its value cut so that it fits in a line of `room` columns. */
function declaration(name: string, value: string, room: number): string {
  const most = Math.max(20, room - name.length - 3)
  return `${name}: ${value.length > most ? `${value.slice(0, most - 1).trimEnd()}…` : value};`
}

function viewLines(views: readonly CatalogView[]): string[] {
  if (views.length === 0) return ["Views: none yet. A view is a component a story file names, export default { component: Poll }, or one that takes no props and the config's views names"]
  const lines = ["Views (the components the stories show; a component with no stories isn't listed)"]
  for (const view of views) lines.push(...viewOf(view))
  return lines
}

function viewOf(view: CatalogView): string[] {
  const stage = view.stage === undefined ? [] : [`${view.stageName} (stage ${view.stage})`]
  const lines = [wrap([`  ${view.file}`, ...stage, storiesText(view.stories, view.file)].join(' · '), COLUMNS, '      ')]
  if (view.problem !== undefined) lines.push(wrap(`    not read: ${view.problem}`, COLUMNS, '      '))
  const info = view.info
  if (info === undefined) return lines
  if (info.generics !== undefined) lines.push(wrapCode(`    generics <${info.generics}>`, '      '))
  for (const prop of info.props) lines.push(propLine(prop, signature(prop)))
  // Untyped, a snippet and a callback say what they are
  for (const snippet of info.snippets) lines.push(propLine(snippet, `${signature(snippet)}${snippet.type === undefined ? ' (a snippet)' : ''}`))
  for (const callback of info.callbacks) lines.push(propLine(callback, callbackSignature(callback)))
  if (info.rest !== undefined) lines.push(`    ...${info.rest}`)
  if (info.extends.length > 0) lines.push(wrapCode(`    and the props of ${info.extends.join(', ')}`, '      '))
  for (const type of info.types) lines.push(wrapCode(`    ${type.text}`, '      '))
  for (const note of info.unread) lines.push(wrap(`    not read: ${note}`, COLUMNS, '      '))
  return lines
}

/**
 * '11 stories in src/Poll.stories.ts: AsDesigned, Empty, …', for each story file, or 'its own AsDesigned, with no
 * stories file' for a view that shows as its own story (the config's views).
 */
function storiesText(stories: readonly string[], view: string): string {
  const byFile = new Map<string, string[]>()
  for (const story of stories) {
    const at = story.lastIndexOf(':')
    const file = story.slice(0, at)
    byFile.set(file, [...(byFile.get(file) ?? []), story.slice(at + 1)])
  }
  const own = byFile.get(view)
  if (own !== undefined && byFile.size === 1) return `its own ${shown(own).join(', ')}, with no stories file`
  const files = [...byFile].map(([file, names]) => `${file}: ${shown(names).join(', ')}`)
  return `${count(stories.length, 'story', 'stories')} in ${files.join('; ')}`
}

/** A prop's line: wrapped as code, so that a member's name and its type stay together. */
function propLine(prop: PropInfo, written: string): string {
  const bindable = prop.bindable ? ' (bindable)' : ''
  const doc = prop.doc === undefined ? '' : `  ${firstSentence(prop.doc)}`
  return wrapCode(`    ${written}${bindable}${doc}`, '      ')
}

/** `name?: type = default`, as much as the view says. */
function signature(prop: PropInfo): string {
  const type = prop.type === undefined ? '' : `: ${prop.type}`
  const value = prop.default === undefined ? '' : ` = ${prop.default}`
  return `${prop.name}${prop.optional ? '?' : ''}${type}${value}`
}

/**
 * A callback as it's called: `onvote(vote: { optionId: string })`, with what it returns unless that's
 * void; `onpick(…)` with no type.
 */
function callbackSignature(prop: PropInfo): string {
  const parts = prop.type === undefined ? { parameters: '…', returns: 'void' } : functionParts(prop.type)
  if (parts === undefined) return signature(prop)
  const returns = parts.returns === 'void' ? '' : `: ${parts.returns}`
  const value = prop.default === undefined ? '' : ` = ${prop.default}`
  return `${prop.name}${prop.optional ? '?' : ''}(${parts.parameters})${returns}${value}`
}

/** A function type's parameters and what it returns: `(a: A) => B` is ['a: A', 'B']; undefined for any other type. */
function functionParts(type: string): { parameters: string; returns: string } | undefined {
  if (!type.startsWith('(')) return undefined
  let depth = 0
  let quote: string | undefined
  for (let i = 0; i < type.length; i++) {
    const char = type[i]!
    if (quote !== undefined) {
      if (char === '\\') i++
      else if (char === quote) quote = undefined
    } else if (char === '"' || char === "'" || char === '`') quote = char
    else if (char === '(' || char === '{' || char === '[' || char === '<') depth++
    else if (char === ')' || char === '}' || char === ']' || (char === '>' && type[i - 1] !== '=')) {
      depth--
      if (depth === 0 && char === ')') {
        const rest = type.slice(i + 1).trim()
        return rest.startsWith('=>') ? { parameters: type.slice(1, i), returns: rest.slice(2).trim() } : undefined
      }
    }
  }
  return undefined
}

function iconLines(icons: Icons): string[] {
  const inline = icons.inline.length === 0 ? '' : `; ${list(named(icons.inline))} ${icons.inline.length === 1 ? 'draws' : 'draw'} inline <svg>`
  if (icons.sets.length === 0 && icons.local.length === 0) return [wrap(`Icons: none imported${inline}.`, COLUMNS, '  ')]
  const lines = ['Icons']
  // A package with no icons named, as `import * as Icons`, is named alone
  for (const set of icons.sets) lines.push(...wrapItems(`  ${set.package}${set.icons.length > 0 ? ':' : ''}`, commas(set.icons.map((icon) => `${icon.name} (${usedBy(icon.views)})`))))
  const folders = new Map<string, Icons['local']>()
  for (const icon of icons.local) {
    const folder = iconsFolder(icon.file) ?? icon.file.slice(0, icon.file.lastIndexOf('/'))
    folders.set(folder, [...(folders.get(folder) ?? []), icon])
  }
  for (const [folder, files] of folders) {
    const items = files.map((icon) => `${icon.file.slice(folder.length + 1)}${icon.views.length === 0 ? '' : ` (${usedBy(icon.views)})`}`)
    lines.push(...wrapItems(`  ${folder}/:`, commas(items)))
  }
  if (icons.inline.length > 0) lines.push(wrap(`  inline <svg> in ${list(named(icons.inline))}`, COLUMNS, '    '))
  return lines
}

/** The views that use something: named when they're few, else counted. */
function usedBy(views: readonly string[]): string {
  return views.length > MOST_NAMED ? count(views.length, 'view') : views.join(', ')
}

function named(views: readonly string[]): string[] {
  return views.length > MOST_NAMED ? [...views.slice(0, MOST_NAMED), `${views.length - MOST_NAMED} more`] : [...views]
}

/** A doc's first sentence. */
function firstSentence(doc: string): string {
  return /^[\s\S]*?[.!?](?=\s|$)/.exec(doc)?.[0] ?? doc
}

/** The items, the first MOST_ITEMS of them and how many more. */
function shown(items: readonly string[]): string[] {
  return items.length > MOST_ITEMS ? [...items.slice(0, MOST_ITEMS), `… and ${items.length - MOST_ITEMS} more`] : [...items]
}

function commas(items: readonly string[]): string[] {
  return items.map((item, index) => (index < items.length - 1 ? `${item},` : item))
}

/**
 * `head`, then the items (the first MOST_ITEMS) and `end`, in lines of at most COLUMNS, each item
 * whole, the lines after the first indented under `head`. `end` closes the last line, or, when it
 * doesn't fit there, a line of its own in line with `head`.
 */
function wrapItems(head: string, items: readonly string[], end?: string): string[] {
  const margin = head.slice(0, head.length - head.trimStart().length)
  const lines: string[] = []
  let line = head
  for (const item of shown(items)) {
    if (line.length + 1 + item.length > COLUMNS) {
      lines.push(line)
      line = `${margin}  ${item}`
    } else {
      line += ` ${item}`
    }
  }
  if (end !== undefined && line.length + 1 + end.length > COLUMNS) {
    lines.push(line)
    line = margin + end
  } else if (end !== undefined) {
    line += ` ${end}`
  }
  lines.push(line)
  return lines
}

/** Code on lines of at most COLUMNS, broken after a `;` or a `,` where it can be, else at a space. */
function wrapCode(text: string, indent: string): string {
  const lines: string[] = []
  let line = text
  while (line.length > COLUMNS) {
    const start = line.length - line.trimStart().length
    let at = Math.max(line.lastIndexOf('; ', COLUMNS - 1), line.lastIndexOf(', ', COLUMNS - 1))
    if (at < COLUMNS / 2) at = line.lastIndexOf(' ', COLUMNS) - 1
    if (at <= start) break
    lines.push(line.slice(0, at + 1).trimEnd())
    line = indent + line.slice(at + 1).trimStart()
  }
  lines.push(line)
  return lines.join('\n')
}

