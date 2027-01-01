// HTML designs, as htmlboard shows them: every HTML file in the folders the config names in `html` is
// a design on the canvas, with its size, name and section read the way htmlboard reads them (see
// htmlboard.ts). A page there that `views` names shows as a view instead (page-views.ts).
//
// Their pages, scripts and stylesheets are served as they are, as htmlboard serves them, with the
// canvas's probe in the pages it shows in frames. Not through Vite's transforms: those turn
// `new URL('components/', import.meta.url)` into a URL without its last slash, which breaks
// htmlboard's components.js, and they'd put a stylesheet's @imports inside it, where the page can't
// say it loaded them. Their images and fonts come from Vite's static files, which are as they are.

import { readFileSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { withProbe } from '../canvas/probe.ts'
import type { Design, Section } from '../canvas/core/types.ts'
import { placeIn } from '../explore.ts'
import { fromRoot } from '../stories.ts'
import { componentPreview, loadManifest } from './htmlboard.ts'

/** A design without a height of its own starts this tall, until its page is measured. */
const START_HEIGHT = 800
/** A component on its own starts this short, and grows to what it shows. */
const FIT_HEIGHT = 100

export interface HtmlDesigns {
  sections: Section[]
  designs: Design[]
  /** What's wrong in the folders, as `folder: problem`. */
  problems: string[]
}

/**
 * The designs in the HTML folders (absolute paths inside `root`), in order, but for the pages that show
 * as views (`isView`, by their files from the root): Melzin's rules take those over. Their ids don't
 * take the ones in `taken`, which holds every id given so far and gets theirs.
 */
export function htmlDesigns(root: string, folders: readonly string[], taken: Set<string> = new Set(), isView: (file: string) => boolean = () => false): HtmlDesigns {
  const sections: Section[] = []
  const designs: Design[] = []
  const problems: string[] = []
  const ids = new Set<string>()
  for (const folder of folders) {
    const name = relative(root, folder).split(sep).join('/') || '.'
    const manifest = loadManifest(folder, root, (problem) => problems.push(`${name}: ${problem}`))
    for (const section of manifest.sections) {
      // A page's variants go with it: they're its file with a query
      const artboards = section.artboards.filter((artboard) => !isView(artboard.file.replace(/[?#].*$/, '')))
      if (artboards.length === 0) continue
      const id = unique(`html:${name}:${section.id}`, ids) // 01-part and 02-part are two with one name
      sections.push(section.description === undefined ? { id, name: section.name } : { id, name: section.name, description: section.description })
      for (const artboard of artboards) {
        const design: Design = {
          id: unique(artboard.id, taken),
          url: encodeURI(`/${artboard.file}`),
          name: artboard.title,
          ref: artboard.file,
          section: id,
          width: artboard.width,
        }
        if (artboard.height !== undefined) design.height = artboard.height
        else design.startHeight = artboard.fit === true ? FIT_HEIGHT : START_HEIGHT
        if (artboard.description !== undefined) design.description = artboard.description
        designs.push(design)
      }
    }
  }
  return { sections, designs, problems }
}

/** `wanted`, or the first of wanted-2, wanted-3… that isn't taken; taken then has it. */
export function unique(wanted: string, taken: Set<string>): string {
  let id = wanted
  for (let n = 2; taken.has(id); n++) id = `${wanted}-${n}`
  taken.add(id)
  return id
}

/** The files of the folders served as they are, by extension: Vite would serve them otherwise. */
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

/**
 * Serves a page, script or stylesheet of the folders: a page with the probe at the top when a frame
 * asks for it, and a component on its own for components/<tag>.html?preview. Returns false for every
 * other request, which Vite then serves.
 */
export function serveHtmlFolders(root: string, folders: readonly string[], request: IncomingMessage, response: ServerResponse): boolean {
  if ((request.method !== 'GET' && request.method !== 'HEAD') || folders.length === 0) return false
  const url = new URL(request.url ?? '/', 'http://melzin.invalid')
  let pathname: string
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    return false
  }
  const extension = extname(pathname).toLowerCase()
  const type = TYPES[extension]
  if (type === undefined) return false
  const file = resolve(root, `.${pathname}`)
  const folderOf = (path: string) => folders.find((folder) => inside(folder, path))
  // A direction's file is served as it will be in its place
  const place = placeIn(fromRoot(root, file) ?? '')
  const folder = folderOf(file) ?? (place === undefined ? undefined : folderOf(resolve(root, place.path)))
  if (folder === undefined) return false
  const page = type.startsWith('text/html')
  const framed = page && request.headers['sec-fetch-dest'] === 'iframe'

  if (page && url.searchParams.has('preview')) {
    const preview = componentPreview(folder, file)
    if (preview !== null) {
      send(request, response, type, framed ? withProbe(preview) : preview)
      return true
    }
  }
  if (!isFile(file)) return false
  let body: string
  try {
    body = readFileSync(file, 'utf8')
  } catch {
    return false
  }
  send(request, response, type, framed ? withProbe(body) : body)
  return true
}

function send(request: IncomingMessage, response: ServerResponse, type: string, body: string): void {
  response.statusCode = 200
  response.setHeader('Content-Type', type)
  response.setHeader('Cache-Control', 'no-store')
  response.end(request.method === 'HEAD' ? undefined : body)
}

function inside(folder: string, path: string): boolean {
  const from = relative(folder, path)
  return from !== '' && from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from)
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}
