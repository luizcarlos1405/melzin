// Finds the project's story files and lists their stories without running them: each file is parsed
// (TypeScript included, with Vite's parser) for its named exports and what its default export says
// statically, as Storybook's indexer does. The frames then run the files themselves. What the canvas
// needs before a frame loads is read the same way, written in place: the sizes and themes a story
// shows in, and its parameters.layout, which says how tall its frames are. So is its time zone, which
// its frame starts in, so the files it's made of run in it, and the component the default export names,
// with the import it comes from, for the catalog to find the view.

import { readFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import picomatch from 'picomatch'
import { glob } from 'tinyglobby'
import { parseSync } from 'vite'
import { autoTitle, idBaseOf, isExportStory, storyNameFromExport, toId, type StoryFilters } from './csf.ts'
import { placeIn } from './explore.ts'
import { UNSEARCHED } from './package.ts'

/** Where stories are, by default: every `.stories.ts` and `.stories.js` file. */
export const DEFAULT_STORIES = ['**/*.stories.{ts,js}']

/** Never searched for stories: dependencies and build output, Meteor's included. */
export const IGNORED = [...UNSEARCHED, '.git', '.meteor/local', '.svelte-kit'].map((folder) => `**/${folder}/**`)

export interface StoryEntry {
  /** Storybook's id for it, like `src-poll--as-designed`. */
  id: string
  /** Its file, from the project's root, with forward slashes. */
  file: string
  /** Its export name. */
  story: string
  /** Its name: the story's own `name`, or the export name in words. */
  name: string
  /** Its file's title. */
  title: string
  /** The sizes it shows at, as it or its file narrows them. Without them, every size. */
  sizes?: string[]
  /** The themes it shows in, as it or its file narrows them. Without them, every theme. */
  themes?: string[]
  /** Its parameters.layout, its own or its file's, when either says. */
  layout?: string
  /** Its time zone, its own or its file's, when it's written in place. */
  timeZone?: string
}

/** What a preview file says statically, for the canvas and the frames. */
export interface PreviewEntry {
  /** Its parameters.layout: every story's, unless its file or itself says another. */
  layout?: string
  /** Its time zone, when it's written in place: every story's, unless its file or itself says another. */
  timeZone?: string
  problems: string[]
}

/** Where a story file or a story shows, as it says: its own sizes and themes, and its parameters.layout. */
interface Placement {
  sizes?: string[]
  themes?: string[]
  layout?: string
}

export interface StoryFile {
  file: string
  title: string
  /**
   * Set when the file is a view with no stories file, which shows as its own `AsDesigned` story
   * (view-index.ts): a `.svelte` file that takes no props, or a plain HTML page.
   */
  view?: 'component' | 'page'
  /**
   * The stories file whose stories it shows in, for a view in a direction that stands in for the one they show
   * (directions.ts). With `view` too, it takes no props, and shows as it's written.
   */
  borrows?: string
  /**
   * The component its default export names, when it's imported in the file: the name it's imported
   * as, the import's specifier as written, and the name the module exports it by, like
   * `{ name: 'Poll', specifier: './Poll.svelte', imported: 'default' }`.
   */
  component?: { name: string; specifier: string; imported: string }
  stories: StoryEntry[]
  /** What's wrong with the file, or what the index couldn't read in it. */
  problems: string[]
}

/** Lists a story file's stories from its source. Never throws: what's wrong goes in `problems`. */
export function indexStoryFile(file: string, source: string): StoryFile {
  const fallbackTitle = autoTitle(file)
  let program: Program
  try {
    const result = parseSync(file, source)
    const error = result.errors[0]
    if (error !== undefined) return { file, title: fallbackTitle, stories: [], problems: [`it doesn't parse: ${error.message}`] }
    program = result.program as unknown as Program
  } catch (error) {
    return { file, title: fallbackTitle, stories: [], problems: [`it doesn't parse: ${error instanceof Error ? error.message : String(error)}`] }
  }

  const problems: string[] = []
  const declarations = topLevelDeclarations(program)
  const imports = importedNames(program)
  const exported: { name: string; init?: Node }[] = []
  let meta: Node | undefined
  let hasDefault = false

  for (const node of program.body) {
    if (node.type === 'ExportDefaultDeclaration') {
      hasDefault = true
      meta = resolveObject(node.declaration, declarations)
    } else if (node.type === 'ExportNamedDeclaration') {
      if (node.exportKind === 'type') continue
      const declaration = node.declaration
      if (declaration) {
        if (declaration.type === 'VariableDeclaration') {
          for (const declarator of declaration.declarations ?? []) {
            for (const name of bindingNames(declarator.id)) exported.push({ name, init: declarator.init ?? undefined })
          }
        } else if ((declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') && declaration.id?.name) {
          exported.push({ name: declaration.id.name })
        }
      }
      for (const specifier of node.specifiers ?? []) {
        if (specifier.exportKind === 'type') continue
        const name = nameOf(specifier.exported)
        if (name === 'default') {
          hasDefault = true
          meta = node.source ? undefined : resolveObject(specifier.local, declarations)
        } else if (name !== undefined) {
          const local = nameOf(specifier.local)
          exported.push({ name, init: node.source || local === undefined ? undefined : declarations.get(local) })
        }
      }
    } else if (node.type === 'ExportAllDeclaration') {
      problems.push('it has `export *`, whose stories can only be found by running it: export each story by name')
    }
  }

  if (!hasDefault) problems.push('it has no default export: export default { component: YourComponent }')
  const metaObject = meta === undefined ? undefined : objectProperties(meta, declarations)
  const title = stringProperty(metaObject, 'title') ?? fallbackTitle
  const idBase = idBaseOf(file, stringProperty(metaObject, 'id'), title)
  const filters: StoryFilters = {}
  for (const key of ['includeStories', 'excludeStories'] as const) {
    const value = metaObject?.get(key)
    if (value === undefined) continue
    const filter = staticFilter(value)
    if (filter === undefined) problems.push(`its ${key} isn't a list of names or a pattern written in place, so the index ignores it`)
    else filters[key] = filter
  }

  const placed = placement(metaObject, declarations, 'its', problems)
  const zoned = timeZoneOf(metaObject, declarations)
  const stories = exported
    .filter(({ name }) => isExportStory(name, filters))
    .map(({ name, init }): StoryEntry => {
      const story = init === undefined ? undefined : resolveObject(init, declarations)
      const properties = story === undefined ? undefined : objectProperties(story, declarations)
      const storyName = stringProperty(properties, 'name')
      const entry: StoryEntry = { id: toId(idBase, name), file, story: name, name: storyName ?? storyNameFromExport(name), title }
      // The story's own replace its file's
      const own = placement(properties, declarations, `${name}'s`, problems)
      const sizes = own.sizes ?? placed.sizes
      const themes = own.themes ?? placed.themes
      const layout = own.layout ?? placed.layout
      const timeZone = timeZoneOf(properties, declarations) ?? zoned
      if (sizes !== undefined) entry.sizes = sizes
      if (themes !== undefined) entry.themes = themes
      if (layout !== undefined) entry.layout = layout
      if (timeZone !== undefined) entry.timeZone = timeZone
      return entry
    })
  if (stories.length === 0 && hasDefault) problems.push('it has no stories: add a named export, like export const AsDesigned = {}')
  const component = componentOf(metaObject, declarations, imports)
  return component === undefined ? { file, title, stories, problems } : { file, title, component, stories, problems }
}

/** The story a view with no stories file shows as, the design as it's written. */
export const AS_DESIGNED = 'AsDesigned'

/**
 * A view's own stories, for a view with no stories file: its `AsDesigned`, under the title and id that a
 * stories file beside it would give it, so a link to it still works once it has one.
 */
export function ownStories(file: string, view: NonNullable<StoryFile['view']>): StoryFile {
  const title = autoTitle(file)
  const story: StoryEntry = { id: toId(title, AS_DESIGNED), file, story: AS_DESIGNED, name: storyNameFromExport(AS_DESIGNED), title }
  return { file, title, view, stories: [story], problems: [] }
}

/** Whether a file that shows is itself the view, and no stories file names it. */
export function isItsView({ view, borrows }: StoryFile): boolean {
  return view !== undefined || borrows !== undefined
}

/** What the preview file says for the canvas and the frames, from its source: its parameters.layout and its time zone. Never throws. */
export function indexPreview(file: string, source: string): PreviewEntry {
  let program: Program
  try {
    const result = parseSync(file, source)
    const error = result.errors[0]
    if (error !== undefined) return { problems: [`it doesn't parse: ${error.message}`] }
    program = result.program as unknown as Program
  } catch (error) {
    return { problems: [`it doesn't parse: ${error instanceof Error ? error.message : String(error)}`] }
  }
  const declarations = topLevelDeclarations(program)
  let preview: Node | undefined
  for (const node of program.body) {
    if (node.type === 'ExportDefaultDeclaration') preview = resolveObject(node.declaration, declarations)
  }
  const problems: string[] = []
  const properties = preview === undefined ? undefined : objectProperties(preview, declarations)
  const { layout } = placement(properties, declarations, 'its', problems, ['layout'])
  const timeZone = timeZoneOf(properties, declarations)
  return { ...(layout === undefined ? {} : { layout }), ...(timeZone === undefined ? {} : { timeZone }), problems }
}

/**
 * The project's story files and their stories, kept up to date as files change, with the views that
 * show with no stories file, as their own `AsDesigned` (ownStories) or, in a direction, in the stories
 * of another (directions.ts), which the server keeps up to date (view-index.ts).
 */
export class StoryIndex {
  readonly root: string
  readonly patterns: readonly string[]
  readonly ignore: readonly string[]
  readonly #files = new Map<string, StoryFile>()
  /** The views with no stories file, by path. */
  #views = new Map<string, StoryFile>()
  readonly #matches: (file: string) => boolean

  constructor(root: string, patterns: readonly string[], ignore: readonly string[]) {
    this.root = root
    this.patterns = patterns
    this.ignore = ignore
    const isMatch = picomatch([...patterns], { ignore: [...ignore], dot: false })
    this.#matches = (file) => isMatch(file)
  }

  /** Finds and indexes every story file. */
  async build(): Promise<void> {
    const files = await glob([...this.patterns], { cwd: this.root, ignore: [...this.ignore], dot: false, onlyFiles: true, expandDirectories: false })
    this.#files.clear()
    await Promise.all(files.map((file) => this.#read(file)))
  }

  /** True when a file, from the root with forward slashes, is a story file by the patterns. */
  matches(file: string): boolean {
    return this.#matches(file)
  }

  /** The file's path from the root, with forward slashes, or undefined when it's outside the root. */
  relative(path: string): string | undefined {
    return fromRoot(this.root, path)
  }

  /**
   * Updates the index after a file was added, changed or removed (an absolute path). Returns true
   * when it was a story file.
   */
  async update(path: string, removed: boolean): Promise<boolean> {
    const file = this.relative(path)
    if (file === undefined || !this.matches(file)) return false
    if (removed) this.#files.delete(file)
    else await this.#read(file)
    return true
  }

  /** A story file, or a view that shows with no stories file, by its path from the root. */
  get(file: string): StoryFile | undefined {
    return this.#files.get(file) ?? this.#views.get(file)
  }

  /** Every story file, and every view that shows with no stories file, by path. */
  files(): StoryFile[] {
    return [...this.#files.values(), ...this.#views.values()].sort(byFile)
  }

  /** The story files alone, by path. */
  storyFiles(): StoryFile[] {
    return [...this.#files.values()].sort(byFile)
  }

  /** The views that show with no stories file, as they are now: they replace those before. */
  setViews(views: readonly StoryFile[]): void {
    this.#views = new Map(views.filter((view) => !this.#files.has(view.file)).map((view) => [view.file, view]))
  }

  stories(): StoryEntry[] {
    return this.files().flatMap((file) => file.stories)
  }

  /** What's wrong across files: each problem with its file, and stories that share an id. */
  problems(): { file: string; message: string }[] {
    const found = this.files().flatMap((file) => file.problems.map((message) => ({ file: file.file, message })))
    const seen = new Map<string, StoryEntry>()
    for (const story of this.stories()) {
      const first = seen.get(story.id)
      if (first === undefined) seen.set(story.id, story)
      else found.push({ file: story.file, message: `${story.story} has the id ${story.id}, like ${first.story} in ${first.file}: ${apart(this.get(first.file)!, this.get(story.file)!)}` })
    }
    return found
  }

  async #read(file: string): Promise<void> {
    let source: string
    try {
      source = await readFile(resolve(this.root, file), 'utf8')
    } catch {
      this.#files.delete(file) // gone between the search and the read
      return
    }
    this.#files.set(file, indexStoryFile(file, source))
  }
}

/**
 * What to change for the stories of two files to have ids of their own: a title, but not in a direction, where
 * the ids come from the paths (idBaseOf). A view there has the ids of a stories file beside it only when that
 * one shows another view.
 */
function apart(first: StoryFile, second: StoryFile): string {
  const files = [first, second]
  const titled = files.filter(({ file }) => placeIn(file) === undefined)
  if (titled.length > 0) return `give ${titled.length > 1 ? 'one file' : titled[0]!.file} a title of its own`
  if (placeIn(first.file)?.direction !== placeIn(second.file)?.direction) return 'rename one of the two directions'
  const view = files.find((file) => isItsView(file) && file.view !== 'page')
  const stories = files.find((file) => !isItsView(file))
  if (view === undefined || stories === undefined) return 'rename one of the two'
  return `have ${stories.file} import ${view.file} itself, as the project's files, like its index.js, lead to the project's view, or rename it if it's of another view`
}

/** A path from the root, with forward slashes, or undefined when it's outside the root (or the root itself). */
export function fromRoot(root: string, path: string): string | undefined {
  const from = relative(root, resolve(root, path))
  if (from === '' || from === '..' || from.startsWith(`..${sep}`) || isAbsolute(from)) return undefined
  return from.split(sep).join('/')
}

function byFile(a: StoryFile, b: StoryFile): number {
  return a.file < b.file ? -1 : a.file > b.file ? 1 : 0
}

// The few ESTree shapes the index reads, loosely typed: Vite's parser returns oxc's ESTree.
interface Node {
  type: string
  [key: string]: any
}
interface Program {
  body: Node[]
}

function topLevelDeclarations(program: Program): Map<string, Node | undefined> {
  const found = new Map<string, Node | undefined>()
  for (const statement of program.body) {
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
    if (declaration?.type !== 'VariableDeclaration') continue
    for (const declarator of declaration.declarations ?? []) {
      if (declarator.id?.type === 'Identifier') found.set(declarator.id.name, declarator.init ?? undefined)
    }
  }
  return found
}

/**
 * Where each name the file imports as a value comes from: the specifier, and the name the module
 * exports it by ('default' for `import Poll from './Poll.svelte'`, '*' for a namespace).
 */
function importedNames(program: Program): Map<string, { specifier: string; imported: string }> {
  const found = new Map<string, { specifier: string; imported: string }>()
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || statement.importKind === 'type' || typeof statement.source?.value !== 'string') continue
    for (const specifier of statement.specifiers ?? []) {
      if (specifier.importKind === 'type' || typeof specifier.local?.name !== 'string') continue
      const imported =
        specifier.type === 'ImportDefaultSpecifier' ? 'default' : specifier.type === 'ImportNamespaceSpecifier' ? '*' : (specifier.imported?.name ?? specifier.imported?.value)
      if (typeof imported === 'string') found.set(specifier.local.name, { specifier: statement.source.value, imported })
    }
  }
  return found
}

/** The component the default export names, when it's a value the file imports, through its own variables. */
function componentOf(
  meta: Map<string, Node> | undefined,
  declarations: Map<string, Node | undefined>,
  imports: Map<string, { specifier: string; imported: string }>,
): StoryFile['component'] {
  const value = written(meta?.get('component'), declarations)
  if (value?.type !== 'Identifier') return undefined
  const found = imports.get(value.name)
  return found === undefined || found.imported === '*' ? undefined : { name: value.name, ...found }
}

/**
 * What's written for a value: follows `x satisfies T`, `x as const`, parentheses and the names of
 * the file's top-level variables to it.
 */
function written(node: Node | undefined, declarations: Map<string, Node | undefined>, depth = 0): Node | undefined {
  if (node === undefined || node === null || depth > 8) return undefined
  switch (node.type) {
    case 'TSSatisfiesExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSTypeAssertion':
    case 'ParenthesizedExpression':
      return written(node.expression, declarations, depth + 1)
    case 'Identifier':
      return declarations.has(node.name) ? written(declarations.get(node.name), declarations, depth + 1) : node
    default:
      return node
  }
}

/** Follows `meta`, `{…} satisfies Meta<…>`, `{…} as Meta` and parentheses to an object literal. */
function resolveObject(node: Node | undefined, declarations: Map<string, Node | undefined>): Node | undefined {
  const value = written(node, declarations)
  return value?.type === 'ObjectExpression' ? value : undefined
}

/** An object literal's properties by name, with those of the objects it spreads that are written in the file. */
function objectProperties(node: Node, declarations: Map<string, Node | undefined>, depth = 0): Map<string, Node> {
  const properties = new Map<string, Node>()
  for (const property of node.properties ?? []) {
    if (property.type === 'SpreadElement') {
      const spread = depth < 8 ? resolveObject(property.argument, declarations) : undefined
      if (spread !== undefined) for (const [key, value] of objectProperties(spread, declarations, depth + 1)) properties.set(key, value)
      continue
    }
    if (property.type !== 'Property' || property.computed) continue
    const key = nameOf(property.key)
    if (key !== undefined) properties.set(key, property.value)
  }
  return properties
}

const EXAMPLES = { sizes: "sizes: ['mobile', 'desktop']", themes: "themes: ['light']" }

/**
 * Where a story file (`whose` is "its") or a story shows, as it says in place: its sizes, its themes and
 * its parameters.layout. One that isn't written in place is a problem, and ignored.
 */
function placement(
  properties: Map<string, Node> | undefined,
  declarations: Map<string, Node | undefined>,
  whose: string,
  problems: string[],
  keys: readonly (keyof Placement)[] = ['sizes', 'themes', 'layout'],
): Placement {
  const placed: Placement = {}
  if (properties === undefined) return placed
  for (const key of ['sizes', 'themes'] as const) {
    const value = keys.includes(key) ? properties.get(key) : undefined
    if (value === undefined) continue
    const names = staticNames(value, declarations)
    if (names === undefined) problems.push(`${whose} ${key} isn't a list of names written in place, like ${EXAMPLES[key]}, so the canvas ignores it`)
    else placed[key] = names
  }
  const parameters = keys.includes('layout') ? resolveObject(properties.get('parameters'), declarations) : undefined
  const layout = parameters === undefined ? undefined : objectProperties(parameters, declarations).get('layout')
  if (layout !== undefined) {
    const value = staticString(layout, declarations)
    if (value === undefined) problems.push(`${whose} parameters.layout isn't a string written in place, like layout: 'fullscreen', so the canvas ignores it`)
    else placed.layout = value
  }
  return placed
}

/**
 * The time zone a story file, a story or the preview file sets, when it's written in place. One that isn't
 * is no problem: the frame sets it once the files have run, all but the local times they made as they did.
 */
function timeZoneOf(properties: Map<string, Node> | undefined, declarations: Map<string, Node | undefined>): string | undefined {
  const value = properties?.get('timeZone')
  return value === undefined ? undefined : staticString(value, declarations)
}

/** A list of strings written in place, like `['mobile', 'desktop']`, or undefined. */
function staticNames(node: Node, declarations: Map<string, Node | undefined>): string[] | undefined {
  const value = written(node, declarations)
  if (value?.type !== 'ArrayExpression') return undefined
  const names: (string | undefined)[] = value.elements.map((element: Node | null) => (element === null ? undefined : staticString(element, declarations)))
  return names.every((name) => name !== undefined) ? [...new Set(names as string[])] : undefined
}

/** A string written in place, or undefined. */
function staticString(node: Node, declarations: Map<string, Node | undefined>): string | undefined {
  const value = written(node, declarations)
  if (value?.type === 'Literal' && typeof value.value === 'string') return value.value
  if (value?.type === 'TemplateLiteral' && value.expressions.length === 0) {
    const text = value.quasis[0]?.value?.cooked
    return typeof text === 'string' ? text : undefined
  }
  return undefined
}

function stringProperty(properties: Map<string, Node> | undefined, key: string): string | undefined {
  const value = properties?.get(key)
  if (value === undefined) return undefined
  if (value.type === 'Literal' && typeof value.value === 'string') return value.value.trim() === '' ? undefined : value.value
  if (value.type === 'TemplateLiteral' && value.expressions.length === 0) {
    const text = value.quasis[0]?.value?.cooked
    return typeof text === 'string' && text.trim() !== '' ? text : undefined
  }
  return undefined
}

function staticFilter(node: Node): string[] | RegExp | undefined {
  if (node.type === 'ArrayExpression') {
    const names = node.elements.map((element: Node | null) => (element?.type === 'Literal' && typeof element.value === 'string' ? element.value : undefined))
    return names.every((name: string | undefined) => name !== undefined) ? names : undefined
  }
  if (node.type === 'Literal' && node.regex) {
    try {
      return new RegExp(node.regex.pattern, node.regex.flags)
    } catch {
      return undefined
    }
  }
  return undefined
}

function nameOf(node: Node | undefined): string | undefined {
  if (node?.type === 'Identifier') return node.name
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value
  return undefined
}

function bindingNames(pattern: Node | undefined): string[] {
  if (!pattern) return []
  switch (pattern.type) {
    case 'Identifier':
      return [pattern.name]
    case 'ObjectPattern':
      return pattern.properties.flatMap((property: Node) => bindingNames(property.type === 'RestElement' ? property.argument : property.value))
    case 'ArrayPattern':
      return pattern.elements.flatMap((element: Node | null) => bindingNames(element ?? undefined))
    case 'AssignmentPattern':
      return bindingNames(pattern.left)
    case 'RestElement':
      return bindingNames(pattern.argument)
    default:
      return []
  }
}
