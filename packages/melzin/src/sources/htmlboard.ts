// htmlboard's designs: which designs a folder of HTML files holds, read as htmlboard reads them, so a
// project that designs in htmlboard sees the same designs on Melzin's canvas. Ported from htmlboard's
// designs.js and components.js, which stay as they are in their own package.
//
// Every HTML file is a design, and its folder is its section, named after the folder without its
// number prefix. Number prefixes on files and folders set the order (01-…, 02-…). A file describes
// itself in its <head>:
//
//   <title>Agenda</title>                                    the design's name
//   <meta name="description" content="…">                    its description
//   <meta name="htmlboard" content="width=390, height=844, category=mobile">   ("skip" leaves it out)
//   <meta name="htmlboard:label" content="claro">            added to the name of the file's own frame
//   <meta name="htmlboard:variant" content="?tema=escuro · escuro">   one more frame of the same file
//   <meta name="htmlboard:themes" content="data-mode: light, dark">  how its themes apply
//
// A designs.json beside them only curates: sections with their titles, the order, a design's values.
// Designs it doesn't list come after the ones it lists, unless it says "unlisted": "hide". The files
// in components/ are pieces of pages, not designs, and designs.json can show them each on its own.

import { existsSync, readdirSync, readFileSync, statSync, type Dirent } from 'node:fs'
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path'

/** Folders the search leaves alone, with the hidden ones. */
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build'])

/** The folder of components, at the top of the designs folder. */
export const COMPONENTS_FOLDER = 'components'
/** The script that makes them custom elements, beside the folder. */
export const COMPONENTS_SCRIPT = 'components.js'
/** A component shows this wide on its own, unless its file says otherwise. */
export const PREVIEW_WIDTH = 480

/** The size of a design of each device, by default; any other is 1200 wide and grows with its page. */
const CATEGORY_SIZES: Record<string, [number, number]> = {
  mobile: [390, 844],
  tablet: [768, 1024],
  components: [720, 600],
  desktop: [1280, 800],
}
const DEFAULT_WIDTH = 1200

/** How a design's themes apply: the attribute on <html> that holds the theme, and the themes. */
export interface Themes {
  attribute: string
  values: string[]
}

export interface Variant {
  query: string
  label: string
  width?: number
  height?: number
  category?: string
}

/** What an HTML file says about itself in its <head>. */
export interface DesignMeta {
  title?: string
  description?: string
  width?: number
  height?: number
  category?: string
  skip?: boolean
  label?: string
  themes?: Themes
  variants: Variant[]
  /** A whole page, not a piece of one: a design, even in components/. */
  page: boolean
}

/** A design as the canvas gets it from htmlboard: its file from the served root, with its query. */
export interface Artboard {
  id: string
  file: string
  title: string
  description?: string
  width: number
  height?: number
  category?: string
  tags?: string[]
  themes?: Themes
  /** A frame as tall as what it shows, however short: a component on its own. */
  fit?: boolean
  [key: string]: unknown
}

export interface ManifestSection {
  id: string
  name: string
  description?: string
  artboards: Artboard[]
  [key: string]: unknown
}

/** The designs as designs.json and the files say them, and anything else designs.json sets. */
interface Curated {
  title: string
  sections: ManifestSection[]
  themes?: Themes
  [key: string]: unknown
}

export interface Manifest extends Curated {
  /** True without a designs.json: every HTML file is a design. */
  autoDiscovered: boolean
}

/** A design before its id and path are final, as the files and designs.json say it. */
interface Found {
  key: string
  file: string
  folder: string
  title: string
  baseTitle?: string
  description?: string
  width?: number
  height?: number
  category?: string
  themes?: Themes
  variantOf?: string
  component?: boolean
  fit?: boolean
  id?: string
  tags?: string[]
  [key: string]: unknown
}

interface Group {
  name: string
  folder: string
  artboards: Found[]
  [key: string]: unknown
}

/**
 * Guesses what a design is for: words in its path first, then its size when it's a screen's (a
 * phone's width, a tablet's portrait 3:4, a desktop's landscape). Boards, flyers and other formats
 * get none. Without a height, a page that grows, only the width counts.
 */
export function inferCategory(file: string, width?: number, height?: number): string | null {
  const lower = file.toLowerCase()
  if (/mobile|phone|iphone/.test(lower)) return 'mobile'
  if (/tablet|ipad/.test(lower)) return 'tablet'
  if (/component|\bui\b|atomic/.test(lower)) return 'components'
  if (/desktop|laptop/.test(lower)) return 'desktop'
  if (!width) return null
  if (width <= 480) return 'mobile'
  if (!height) return width >= 1024 ? 'desktop' : width >= 600 ? 'tablet' : null
  const ratio = height / width
  if (width >= 600 && width <= 1100 && ratio >= 1.3 && ratio <= 1.45) return 'tablet'
  if (width >= 1024 && ratio <= 0.8) return 'desktop'
  return null
}

/** "01-home" → "home": a number prefix of up to three digits only orders. */
export function stripPrefix(name: string): string {
  return name.replace(/^\d{1,3}[-_. ]+(?=\S)/, '')
}

export function slugify(text: string): string {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** A file or folder name as a title: prefix and extension off, - and _ as spaces. */
function humanize(name: string): string {
  return (
    stripPrefix(name.replace(/\.html?$/i, ''))
      .replace(/[-_]+/g, ' ')
      .trim() || name
  )
}

function folderTitle(folder: string): string {
  return folder.split('/').map(humanize).join(' / ')
}

/** A design's id: its path without prefixes and extension, and with its query, as a slug. */
function designId(file: string): string {
  const [filePath = '', query = ''] = file.split(/\?(.*)/s)
  const bare = filePath
    .replace(/\.html?$/i, '')
    .split('/')
    .map(stripPrefix)
    .join('/')
  return slugify(query ? `${bare}-${query}` : bare)
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

function compact<T extends object>(object: T): T {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== '')) as T
}

// ---------------------------------------------------------------- what a file says

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const value = code[1]!.toLowerCase() === 'x' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10)
      return Number.isFinite(value) ? String.fromCodePoint(value) : whole
    }
    return ENTITIES[code.toLowerCase()] ?? whole
  })
}

/** The attributes of an HTML tag, like `<meta name="x" content="y">`: names in lowercase, values decoded. */
export function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const match of tag.matchAll(/([^\s"'<>/=]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    found[match[1]!.toLowerCase()] = decode(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return found
}

/** `<meta name="htmlboard" content="width=390, height=844, category=mobile">`, or "skip". */
function parseSettings(content: string): Pick<DesignMeta, 'skip' | 'width' | 'height' | 'category'> {
  const settings: Pick<DesignMeta, 'skip' | 'width' | 'height' | 'category'> = {}
  for (const part of content.split(/[,;]/)) {
    const [rawKey = '', ...rest] = part.split('=')
    const key = rawKey.trim().toLowerCase()
    const value = rest.join('=').trim()
    if (key === 'skip' && (!value || /^(true|yes)$/i.test(value))) settings.skip = true
    else if ((key === 'width' || key === 'height') && /^\d+$/.test(value) && Number(value) > 0) settings[key] = Number(value)
    else if (key === 'category' && value) settings.category = value.toLowerCase()
  }
  return settings
}

// A variant's own setting, as the htmlboard tag says it: width=390, height=844, category=mobile
const VARIANT_SETTING = /^(width|height|category)=[^,;\s]+[,;]?$/i
const LABEL_START = /^[·|:,\-–—]+\s*/

/**
 * `<meta name="htmlboard:variant" content="?tema=escuro · escuro">`: the file once more, with a query
 * string, a size (width=390, height=844) or both, then a label. A query may leave out its "?".
 */
function parseVariant(content: string): Variant | null {
  const tokens = content.trim().split(/\s+/)
  let query = ''
  const settings: string[] = []
  let index = 0
  for (; index < tokens.length; index++) {
    const token = tokens[index]!
    if (VARIANT_SETTING.test(token)) settings.push(token.replace(/[,;]$/, ''))
    else if (token.startsWith('?') && !query) query = token
    else if (index === 0 && !LABEL_START.test(token)) query = `?${token}`
    else break
  }
  if (query === '?') query = ''
  const { width, height, category } = parseSettings(settings.join(','))
  if (!query && !width && !height) return null
  return { query, label: tokens.slice(index).join(' ').replace(LABEL_START, '').trim(), ...compact({ width, height, category }) }
}

/**
 * How a design's themes apply, as `<meta name="htmlboard:themes">` says: the attribute on <html> that
 * holds the theme, then the themes ("data-mode: light, dark"; "class: light, dark" for classes on
 * <html>). Without an attribute it's data-theme.
 */
export function parseThemes(content: string): Themes | null {
  const named = String(content).match(/^\s*([\w-]+)\s*:(.*)$/s)
  const values = (named ? named[2]! : String(content)).split(/[\s,]+/).filter(Boolean)
  if (!named && values.length === 0) return null
  return { attribute: named ? named[1]!.toLowerCase() : 'data-theme', values }
}

/** designs.json's "themes": `{ "attribute": "class", "values": [...] }`, or just the themes, for data-theme. */
export function normalizeThemes(themes: unknown): Themes | undefined {
  const value = Array.isArray(themes) ? { values: themes } : themes
  if (!value || typeof value !== 'object') return undefined
  const object = value as { attribute?: unknown; values?: unknown }
  const attribute = String(object.attribute ?? 'data-theme').trim().toLowerCase() || 'data-theme'
  const values = (Array.isArray(object.values) ? object.values : []).map((item) => String(item).trim()).filter(Boolean)
  return { attribute, values }
}

/** A whole page (`<!DOCTYPE html>` or `<html>` first), not a piece of one. */
export function isPage(html: string): boolean {
  return /^\s*(?:<!--[\s\S]*?-->\s*)*(?:<!doctype\s+html|<html[\s>])/i.test(html)
}

/** What an HTML file says about itself, in its <head> (see the top of this file). */
export function parseDesignMeta(html: string): DesignMeta {
  const end = html.search(/<\/head\s*>|<body[\s>]/i)
  const head = end >= 0 ? html.slice(0, end) : html.slice(0, 65536)
  const meta: DesignMeta = { variants: [], page: isPage(html) }
  const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (title) {
    const text = decode(title[1]!).replace(/\s+/g, ' ').trim()
    if (text) meta.title = text
  }
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    const found = attributes(tag)
    const name = (found.name ?? '').toLowerCase()
    const content = (found.content ?? '').trim()
    if (!content) continue
    if (name === 'description') meta.description = content
    else if (name === 'htmlboard') Object.assign(meta, parseSettings(content))
    else if (name === 'htmlboard:label') meta.label = content
    else if (name === 'htmlboard:themes') {
      const themes = parseThemes(content)
      if (themes !== null) meta.themes = themes
    } else if (name === 'htmlboard:variant') {
      const variant = parseVariant(content)
      if (variant !== null) meta.variants.push(variant)
    }
  }
  return meta
}

const metaCache = new Map<string, { mtimeMs: number; size: number; meta: DesignMeta }>()

/** parseDesignMeta for a file, read again only when it changed; null when it's gone. */
function readDesignMeta(path: string): DesignMeta | null {
  let stat
  try {
    stat = statSync(path)
  } catch {
    return null
  }
  const cached = metaCache.get(path)
  if (cached !== undefined && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.meta
  let meta: DesignMeta
  try {
    meta = parseDesignMeta(readFileSync(path, 'utf8'))
  } catch {
    meta = { variants: [], page: false }
  }
  metaCache.set(path, { mtimeMs: stat.mtimeMs, size: stat.size, meta })
  return meta
}

// ---------------------------------------------------------------- the designs in a folder

function fileDesign(file: string, folder: string, meta: DesignMeta): Found {
  const title = meta.title ?? humanize(posix.basename(file))
  const device = CATEGORY_SIZES[meta.category ?? inferCategory(file) ?? '']
  const width = meta.width ?? device?.[0] ?? DEFAULT_WIDTH
  const height = meta.height ?? (meta.width ? undefined : device?.[1])
  return compact({
    key: file,
    file,
    folder,
    title: meta.label ? `${title} · ${meta.label}` : title,
    baseTitle: title,
    description: meta.description,
    width,
    height,
    category: meta.category,
    themes: meta.themes,
  })
}

// A variant of a file's design: another query string (a state the page builds from its URL), another
// size (the same page at a phone's width), or both. Without a height of its own, a variant that
// changes the width grows with its page. One that only changes the size loads the same URL as its
// file, so its id comes from its label.
function variantDesign(base: Found, { query = '', label, width, height, category }: Variant): Found {
  const sized = Boolean(width || height)
  const size = sized ? { width: width ?? base.width, height: height ?? (width ? undefined : base.height) } : {}
  const sizeName = sized ? `${size.width}${size.height ? ` × ${size.height}` : ''}` : ''
  const name = label || [query.slice(1), sizeName].filter(Boolean).join(' · ')
  return compact({
    ...base,
    ...size,
    key: base.file + query + (sized ? `@${size.width}x${size.height ?? ''}` : ''),
    file: base.file + query,
    title: `${base.baseTitle} · ${name}`,
    // A new size is a new device: its category comes from its size, unless it says one
    category: sized ? category : (category ?? base.category),
    id: sized ? `${designId(base.file + query)}-${slugify(name)}` : undefined,
    variantOf: base.file,
  })
}

function entriesOf(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith('.') && !IGNORED_DIRS.has(entry.name))
      .sort((a, b) => byName(a.name, b.name))
  } catch {
    return []
  }
}

/**
 * Every design in the folder, in order: a folder's files by name (number prefixes order them), each
 * followed by its variants, then its subfolders by name. The pieces in components/ are left out (a
 * whole page there is still a design).
 */
function scanDesigns(baseDir: string): Found[] {
  const designs: Found[] = []
  const walk = (dir: string, folder: string) => {
    const entries = entriesOf(dir)
    for (const entry of entries) {
      if (!entry.isFile() || !/\.html?$/i.test(entry.name)) continue
      const file = folder ? `${folder}/${entry.name}` : entry.name
      const meta = readDesignMeta(join(dir, entry.name))
      if (meta === null || meta.skip || (folder === COMPONENTS_FOLDER && !meta.page)) continue
      const base = fileDesign(file, folder, meta)
      designs.push(base)
      for (const variant of meta.variants) designs.push(variantDesign(base, variant))
    }
    for (const entry of entries) {
      if (entry.isDirectory()) walk(join(dir, entry.name), folder ? `${folder}/${entry.name}` : entry.name)
    }
  }
  walk(baseDir, '')
  return designs
}

/** A name a custom element can have: lowercase, starting with a letter, with a hyphen. */
export function isTagName(name: string): boolean {
  const reserved = ['annotation-xml', 'color-profile', 'font-face', 'font-face-src', 'font-face-uri', 'font-face-format', 'font-face-name', 'missing-glyph']
  return /^[a-z][-.0-9_a-z·À-\u{EFFFF}]*$/u.test(name) && name.includes('-') && !reserved.includes(name)
}

/**
 * The components in the folder's components/, by name, as designs that show each one on its own: its
 * file's example, at components/<tag>.html?preview. A component's file can give its size as a design does.
 */
function scanComponents(baseDir: string): Found[] {
  return entriesOf(join(baseDir, COMPONENTS_FOLDER))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html') && isTagName(entry.name.slice(0, -5)))
    .flatMap((entry) => {
      const meta = readDesignMeta(join(baseDir, COMPONENTS_FOLDER, entry.name))
      if (meta === null || meta.skip || meta.page) return []
      const tag = entry.name.slice(0, -5)
      const file = `${COMPONENTS_FOLDER}/${entry.name}`
      return [
        compact({
          key: file,
          file: `${file}?preview`,
          folder: COMPONENTS_FOLDER,
          id: designId(file),
          title: `<${tag}>`,
          description: meta.description,
          width: meta.width ?? PREVIEW_WIDTH,
          height: meta.height,
          fit: !meta.height || undefined,
          category: 'components',
          component: true,
        }),
      ]
    })
}

/** Designs grouped in a section per folder, in order (`rootName` for the files at the top). */
function groupByFolder(designs: Found[], rootName = ''): Group[] {
  const groups = new Map<string, Group>()
  for (const design of designs) {
    const folder = design.folder ?? ''
    if (!groups.has(folder)) groups.set(folder, { name: folder ? folderTitle(folder) : rootName, folder, artboards: [] })
    groups.get(folder)!.artboards.push(design)
  }
  return [...groups.values()]
}

// ---------------------------------------------------------------- designs.json

const OVERRIDES = ['title', 'description', 'width', 'height', 'category', 'tags', 'id', 'themes'] as const

type Entry = { file: string; [key: string]: unknown }

function toEntry(entry: unknown): Entry | null {
  if (typeof entry === 'string') return entry ? { file: entry } : null
  if (entry === null || typeof entry !== 'object' || !(entry as { file?: unknown }).file) return null
  return { ...(entry as object), file: String((entry as { file: unknown }).file) }
}

const normFolder = (folder: unknown) => String(folder).replace(/\\/g, '/').replace(/^\.?\/+|\/+$/g, '')

/** A designs.json entry: the file's own design, or a variant of it, with the entry's values on top. */
function resolveEntry(entry: Entry, byKey: Map<string, Found>): Found {
  const file = entry.file
  let design = byKey.get(file)
  if (design === undefined && file.includes('?')) {
    const base = byKey.get(file.split('?')[0]!)
    if (base !== undefined) design = variantDesign(base, { query: file.slice(file.indexOf('?')), label: '' })
  }
  if (design === undefined) {
    const filePath = file.split('?')[0]!
    const folder = posix.dirname(filePath)
    design = { key: file, file, folder: folder === '.' ? '' : folder, title: humanize(posix.basename(filePath)) }
  }
  const resolved: Found = { ...design }
  for (const key of OVERRIDES) if (entry[key] !== undefined) resolved[key] = entry[key] as never
  return resolved
}

/**
 * designs.json's sections filled from the files, then the designs it doesn't list. Components show
 * where it lists them, and all of them with "components": "show".
 */
function curate(config: Record<string, unknown>, designs: Found[], components: Found[] = []): Record<string, unknown> & { sections: Group[] } {
  const showComponents = config.components === 'show' || config.components === true
  const found = [...designs, ...components]
  const byKey = new Map(found.map((design) => [design.key, design]))
  const sources = (Array.isArray(config.sections) ? config.sections : []).map((section: Record<string, unknown>) => ({
    section,
    entries: ((section.designs ?? section.artboards ?? []) as unknown[]).map(toEntry).filter((entry): entry is Entry => entry !== null),
  }))
  const listed = new Set(sources.flatMap(({ entries }) => entries.map((entry) => entry.file)))
  const used = new Set<string>()
  const free = (design: Found) => !used.has(design.key) && !listed.has(design.key)

  const sections: Group[] = sources.map(({ section, entries }) => {
    const artboards: Found[] = []
    const add = (design: Found) => {
      used.add(design.key)
      artboards.push(design)
    }
    for (const entry of entries) {
      add(resolveEntry(entry, byKey))
      // A file's variants follow it, unless designs.json places them itself
      if (!entry.file.includes('?')) for (const design of found) if (design.variantOf === entry.file && free(design)) add(design)
    }
    // { "folder": "…" } brings the folder's designs it doesn't list
    if (section.folder) for (const design of found) if (design.folder === normFolder(section.folder) && free(design)) add(design)
    const { designs: _designs, artboards: _artboards, title, ...rest } = section
    // Its folder as designs.json says it: it only names the section when nothing else does
    return { ...rest, name: String(section.name ?? title ?? ''), folder: section.folder ? String(section.folder) : '', artboards }
  })

  // A section owns a folder it names, or the one folder (not the top) all its designs come from; the
  // folder's new designs join it.
  const owners = new Map<string, number>()
  sources.forEach(({ section }, index) => {
    const folders = section.folder ? [normFolder(section.folder)] : [...new Set(sections[index]!.artboards.map((design) => design.folder ?? ''))]
    if (folders.length !== 1 || (!section.folder && !folders[0])) return
    owners.set(folders[0]!, owners.has(folders[0]!) && owners.get(folders[0]!) !== index ? -1 : index)
  })

  const unlisted = found.filter((design) => !used.has(design.key) && (!design.component || showComponents))
  const rest: Found[] = []
  for (const design of unlisted) {
    const owner = owners.get(design.folder ?? '')
    if (owner !== undefined && owner >= 0) sections[owner]!.artboards.push(design)
    else if (design.component || config.unlisted !== 'hide') rest.push(design)
  }
  // Without sections of its own, designs.json only sets things: the files at the top keep a first row
  // without a title, as without designs.json.
  sections.push(...groupByFolder(rest, sources.length ? 'Unlisted' : ''))

  const { sections: _sections, themes, ...top } = config
  return { ...top, ...compact({ themes: normalizeThemes(themes) }), sections }
}

/** Ids, paths from the served root and categories, and nothing the canvas doesn't need. */
function finalize(manifest: Record<string, unknown> & { sections: Group[] }, prefix = ''): Curated {
  const usedIds = new Set<string>()
  const uniqueId = (wanted: string) => {
    let id = wanted || 'design'
    for (let n = 2; usedIds.has(id); n++) id = `${wanted}-${n}`
    usedIds.add(id)
    return id
  }
  const sections = manifest.sections.map((section, index): ManifestSection => {
    const { folder, artboards, ...rest } = section
    const name = section.name ?? ''
    return {
      ...rest,
      id: section.id !== undefined && section.id !== null ? String(section.id) : slugify(name) || (folder ? slugify(folder.split('/').map(stripPrefix).join('-')) : `section-${index + 1}`),
      name,
      artboards: artboards.map((design): Artboard => {
        const { key: _key, folder: _folder, baseTitle: _baseTitle, variantOf: _variantOf, component: _component, ...board } = design
        const category = board.category ?? inferCategory(design.file.split('?')[0]!, board.width, board.height) ?? undefined
        if (board.themes !== undefined) board.themes = normalizeThemes(board.themes)
        return compact({
          ...board,
          id: uniqueId(board.id ?? designId(design.file)),
          file: prefix ? posix.join(prefix, design.file) : design.file,
          category,
        }) as Artboard
      }),
    }
  })
  return { ...manifest, title: String(manifest.title ?? ''), sections }
}

/**
 * What htmlboard shows for a designs folder: its files, curated by its designs.json when it has one.
 * Files are given from `rootDir`, a folder that contains it, which is where they're served from.
 * Says in `warn` what's wrong with a designs.json it can't read.
 */
export function loadManifest(baseDir: string, rootDir = baseDir, warn: (message: string) => void = () => {}): Manifest {
  const prefix = relative(rootDir, baseDir).split(sep).join('/')
  const title = basename(resolve(baseDir)) || 'Designs'
  const found = scanDesigns(baseDir)
  const configPath = join(baseDir, 'designs.json')
  if (existsSync(configPath)) {
    try {
      const config = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>
      return { ...finalize(curate({ title, ...config }, found, scanComponents(baseDir)), prefix), autoDiscovered: false }
    } catch (error) {
      warn(`its designs.json can't be read (${error instanceof Error ? error.message : String(error)}), so the canvas shows the files without it`)
    }
  }
  return { ...finalize({ title, sections: groupByFolder(found) }, prefix), autoDiscovered: true }
}

/** How a component is used: the comment its file starts with, else the bare element. */
export function componentExample(html: string, tag: string): string {
  const comment = html.match(/^\s*<!--([\s\S]*?)-->/)
  return comment?.[1]!.trim() || `<${tag}></${tag}>`
}

/**
 * The page that shows a component on its own (components/<tag>.html?preview): its example, with the
 * stylesheets at the top of the designs folder and components.js. Null for any other file.
 */
export function componentPreview(designsDir: string, file: string): string | null {
  if (dirname(file) !== join(designsDir, COMPONENTS_FOLDER) || !/\.html$/.test(file)) return null
  const tag = basename(file, '.html')
  if (!isTagName(tag)) return null
  let html: string
  try {
    html = readFileSync(file, 'utf8')
  } catch {
    return null
  }
  if (isPage(html)) return null
  const stylesheets = readdirSync(designsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.css$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort()
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>&lt;${tag}&gt;</title>
${stylesheets.map((name) => `  <link rel="stylesheet" href="../${encodeURI(name)}">\n`).join('')}  <script type="module" src="../${COMPONENTS_SCRIPT}"></script>
  <style>body { display: grid; gap: 16px; margin: 0; padding: 24px; }</style>
</head>
<body>
${componentExample(html, tag)}
</body>
</html>
`
}
