// What a change touches, for `melzin check --changed`. The server says what each story file and HTML page
// loads at any depth (build.ts), and git says which files changed (commands/git.ts). Sound before precise:
// a file the server places touches the designs that load it, and one it can't place, but that a page
// could load by its address, like an image or a stylesheet, touches every design, and so does a file that
// every design loads or builds with. So does a file deleted, which the server can't place: a design may
// have loaded it by a name that leads nowhere now, or to another file. Only what no page can load touches
// nothing: a module no story loads, docs and tests. And for `melzin check --staged`, which designs surely
// load the files on disk that aren't as staged (loadersOf). Pure.

import picomatch from 'picomatch'

/** What a design loads at any depth, or what every design does, as files from the root, the way the server names them. */
export interface Reach {
  /** The files: itself, and those it imports, links and @imports, deleted ones too. */
  files: ReadonlySet<string>
  /** Where its imports that lead to no file would lead: a file deleted that's still imported, or one to add. */
  wanted: ReadonlySet<string>
  /** The patterns of the files it may load, like an import.meta.glob's: 'src/icons/*.svg'. */
  globs: readonly string[]
}

/** A file every design loads or builds with: the preview file, the config, Vite's and the other build configs. */
export interface SharedRoot {
  file: string
  /** Why it touches every design: "it's the preview file, which every story loads". */
  why: string
  /** Why what it loads does: "the preview file loads it". */
  loads: string
  reach: Reach
}

/** What the designs load. */
export interface Loads {
  /** The project's root: absolute, with forward slashes. The files outside it are named by their whole path. */
  root: string
  /** Vite's public folder, whose files any page can load by their address. Undefined when there's none. */
  publicDir?: string
  /** The folders whose files a page can load by their address: '' for the root, always, and those Vite allows, like the workspace's around it. */
  served: readonly string[]
  /**
   * The folders besides the root where the config says Vite reads build files: its envDir, and where it
   * looks for the PostCSS config. The build files there and in the folders above count as the root's.
   */
  buildFolders: readonly string[]
  /** The kinds of stylesheet the Vite config gives a preprocessor's options for, like additionalData or loadPaths: 'scss', 'less'… */
  preprocessed: readonly string[]
  shared: readonly SharedRoot[]
  /** By story file: a view with no stories file, and a page that's a view, is its own. */
  stories: ReadonlyMap<string, Reach>
  /** The HTML designs, and the HTML pages that are views. */
  pages: readonly Page[]
}

export interface Page {
  /** An HTML design's id, or a page view's file, which is its story file. */
  id: string
  kind: 'design' | 'view'
  /** Its own file. */
  file: string
  /**
   * The folders whose files it may load: the `html` folder it's in, else its own, and for a page in a direction the
   * one at its place too, whose files stand in for those the direction hasn't. '' for the root.
   */
  folders: readonly string[]
  reach: Reach
}

/** What the server finds of the files changed, now: those deleted, and those that are folders, as a git submodule is. */
export interface Found {
  gone?: ReadonlySet<string>
  folders?: ReadonlySet<string>
}

export interface Touched {
  /** A change that touches every design: the file, and why. */
  all?: { file: string; why: string }
  /** The story files touched, page views included, in the order given. */
  storyFiles: string[]
  /** The HTML designs touched, by id, in the order given. */
  designs: string[]
}

/**
 * Files that say how every module builds: Svelte's, Vite's, PostCSS's and Tailwind's configs, and Vite's
 * .env files (.env.production.local too). In the root, in a folder above it, where Vite looks for them
 * too, or in a folder the config names for them.
 */
const BUILD_FILE = /^(?:(?:svelte|vite|postcss|tailwind)\.config\.[cm]?[jt]s|\.postcssrc(?:\.\w+)?|\.env(?:\.[\w-]+)*)$/
/** TypeScript's configs: in the root, they say how every module builds, and elsewhere, how the files in their folder do (configFolder). */
const TS_CONFIG = /^[tj]sconfig(?:\.[\w-]+)?\.json$/
/** Files that say which packages are installed: in the root, or in a folder above it, as a workspace's are. */
const PACKAGE_FILES: ReadonlySet<string> = new Set(['package.json', 'bun.lock', 'bun.lockb', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'yarn.lock'])
/** Files that say how the files in their folder resolve or build, wherever the folder is: a workspace package's package.json, a tsconfig.json. */
const FOLDER_CONFIG = /^(?:package\.json|[tj]sconfig(?:\.[\w-]+)?\.json)$/
/**
 * Why a file deleted touches every design. One the designs load now is one that's still named, and the
 * server sees only the names that lead somewhere: a design may have loaded it by a tsconfig.json's paths,
 * a package.json's imports or a package of the workspace, whose names lead nowhere once it's gone, or by
 * one that leads to another file now, as ./alt is alt/index.ts once alt.ts is gone.
 */
const GONE = "it's deleted, and Melzin can't tell which designs loaded it"
/** Why a folder that changed touches every design: git names a submodule whose commit or files changed, and a repository it doesn't track yet, by its folder alone. */
const FOLDER = "it's a folder, as a git submodule is, and Melzin can't tell which of its files changed"
/** Files a page loads by their address, rather than as modules: stylesheets, images, media, fonts. Vite's assets. */
const LOADABLE = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss|apng|bmp|png|jpe?g|jfif|pjpeg|pjp|gif|svg|ico|webp|avif|cur|jxl|mp4|webm|ogg|mp3|wav|flac|aac|opus|mov|m4a|vtt|woff2?|eot|ttf|otf|webmanifest|pdf|txt|wasm)$/i

/** The designs that the files changed (from the root, as `loads` names them; deleted ones too) touch. */
export function touched(changed: readonly string[], loads: Loads, { gone = new Set(), folders = new Set() }: Found = {}): Touched {
  const all = (file: string, why: string): Touched => ({
    all: { file, why },
    storyFiles: [...loads.stories.keys()],
    designs: loads.pages.filter((page) => page.kind === 'design').map((page) => page.id),
  })
  const isServed = (file: string) => loads.served.some((folder) => isIn(file, folder))
  for (const file of changed) {
    const why = everyDesign(file, loads) ?? (!isServed(file) ? undefined : folders.has(file) ? FOLDER : gone.has(file) ? GONE : undefined)
    if (why !== undefined) return all(file, why)
  }
  const reaches = reachesFile(loads.root)
  /** The files changed that the designs are known to load, or not to. */
  const placed = new Set<string>()
  const storyFiles = new Set<string>()
  const designs = new Set<string>()
  const touch = (page: Page) => (page.kind === 'design' ? designs.add(page.id) : storyFiles.add(page.id))
  for (const [storyFile, reach] of loads.stories) {
    for (const file of changed) {
      if (!reaches(reach, file)) continue
      placed.add(file)
      storyFiles.add(storyFile)
    }
  }
  // A page's own file touches it alone; any other file in its folders can be one it loads
  const own = new Set(loads.pages.map((page) => page.file))
  for (const page of loads.pages) {
    for (const file of changed) {
      if (!(reaches(page.reach, file) || (!own.has(file) && page.folders.some((folder) => isIn(file, folder))))) continue
      placed.add(file)
      touch(page)
    }
  }
  for (const file of changed) {
    const folder = configFolder(file)
    if (folder === undefined) continue
    placed.add(file)
    const isUnder = (reach: Reach) => [...reach.files].some((each) => isIn(each, folder))
    if (loads.shared.some((root) => isUnder(root.reach))) return all(file, 'it says how the files in its folder build, and every design loads some of them')
    for (const [storyFile, reach] of loads.stories) if (isUnder(reach)) storyFiles.add(storyFile)
    for (const page of loads.pages) if (isUnder(page.reach)) touch(page)
  }
  for (const file of changed) {
    if (!placed.has(file) && LOADABLE.test(file) && isServed(file)) return all(file, "Melzin can't tell which designs load it, and a page can load it by its address")
  }
  return {
    storyFiles: [...loads.stories.keys()].filter((file) => storyFiles.has(file)),
    designs: loads.pages.filter((page) => designs.has(page.id)).map((page) => page.id),
  }
}

/** Who surely loads a file: every design, or the story files and HTML designs that do. */
export interface Loaders {
  file: string
  /** Why every design loads it: it's one of the files every design loads or builds with, or one of them loads it. */
  every?: string
  /** The story files that load it, page views included, in the server's order. */
  storyFiles: string[]
  /** The HTML designs that load it, by id, in the server's order. */
  designs: string[]
}

/**
 * Who surely loads each of the files, for `melzin check --staged`, which checks what's staged from the
 * files on disk: a file the server found a design loads, where an import of one leads, or one its
 * pattern finds; and those every design loads or builds with (the preview file, the configs) and what
 * they load. Unlike what touched() counts, not a file a design may load: an asset in its folder or
 * one the server can't place, a file deleted that nothing names, a folder. The files no design surely
 * loads are left out.
 */
export function loadersOf(files: readonly string[], loads: Loads): Loaders[] {
  const reaches = reachesFile(loads.root)
  const found: Loaders[] = []
  for (const file of files) {
    const root = loads.shared.find((each) => file === each.file || reaches(each.reach, file))
    const storyFiles = new Set<string>()
    const designs = new Set<string>()
    for (const [storyFile, reach] of loads.stories) if (reaches(reach, file)) storyFiles.add(storyFile)
    for (const page of loads.pages) if (reaches(page.reach, file)) (page.kind === 'design' ? designs : storyFiles).add(page.id)
    if (root === undefined && storyFiles.size === 0 && designs.size === 0) continue
    found.push({
      file,
      ...(root === undefined ? {} : { every: file === root.file ? root.why : root.loads }),
      storyFiles: [...loads.stories.keys()].filter((each) => storyFiles.has(each)),
      designs: loads.pages.filter((page) => designs.has(page.id)).map((page) => page.id),
    })
  }
  return found
}

/** Why a file touches every design: every design loads it or builds with it. Undefined when it doesn't. */
function everyDesign(file: string, loads: Loads): string | undefined {
  const reaches = reachesFile(loads.root)
  for (const root of loads.shared) {
    if (file === root.file) return root.why
    if (reaches(root.reach, file)) return root.loads
  }
  if (loads.publicDir !== undefined && isIn(file, loads.publicDir)) return "it's in the public folder, whose files any page can load by their address"
  const at = file.lastIndexOf('/')
  const name = file.slice(at + 1)
  const folder = at < 0 ? '' : file.slice(0, at) || '/'
  const holds = (start: string) => isAtOrAbove(folder, start, loads.root)
  if ((folder === '' && TS_CONFIG.test(name)) || (BUILD_FILE.test(name) && ['', ...loads.buildFolders].some(holds))) return 'it says how every module builds'
  if (PACKAGE_FILES.has(name) && holds('')) return 'it says which packages are installed'
  const kind = /\.(\w+)$/.exec(name)?.[1]?.toLowerCase()
  if (kind !== undefined && loads.preprocessed.includes(kind)) return `the Vite config gives .${kind} stylesheets options, which can make every one load it`
  return undefined
}

/** Whether a folder is another, or one above it: both as the server names them. */
function isAtOrAbove(folder: string, start: string, root: string): boolean {
  const whole = (each: string) => (each === '' ? root : isOutside(each) ? each : `${root}/${each}`)
  const above = whole(folder)
  return above === '/' || whole(start) === above || whole(start).startsWith(`${above}/`)
}

/** Whether a reach has a file: as one of its files, as where an import that leads nowhere would lead, or by a pattern. */
function reachesFile(root: string): (reach: Reach, file: string) => boolean {
  const matchers = new Map<string, (file: string) => boolean>()
  const matches = (glob: string, file: string) => {
    let isMatch = matchers.get(glob)
    if (isMatch === undefined) {
      isMatch = picomatch(glob, { dot: true })
      matchers.set(glob, isMatch)
    }
    return isMatch(file) || (isOutside(glob) && !isOutside(file) && isMatch(`${root}/${file}`))
  }
  return (reach, file) => reach.files.has(file) || [...reach.wanted].some((wanted) => isWhere(file, wanted)) || reach.globs.some((glob) => matches(glob, file))
}

/**
 * The folder whose files a package.json or a tsconfig.json says how to build or resolve: below the root,
 * beside it as a workspace package's is, or above it, for the files outside the root that have none of
 * their own. Those in the root say how every design builds, and so do a package.json above it and the
 * tsconfig.json the root's files build with (everyDesign).
 */
function configFolder(file: string): string | undefined {
  const at = file.lastIndexOf('/')
  return at < 0 || !FOLDER_CONFIG.test(file.slice(at + 1)) ? undefined : file.slice(0, at)
}

/**
 * Whether a file is where an import that leads to no file would lead: that path, the path with an
 * extension (./format is format.ts), the same name with another (./format.js is format.ts, as Vite
 * resolves it), or an index in that folder.
 */
export function isWhere(file: string, wanted: string): boolean {
  if (file === wanted) return true
  const bare = (path: string) => path.replace(/\.[^./]+$/, '')
  return bare(file) === wanted || bare(file) === bare(wanted) || file.startsWith(`${wanted}/index.`)
}

/** Whether a file is in a folder, both as the server names them: from the root ('' is the root itself), or whole outside it. */
function isIn(file: string, folder: string): boolean {
  if (folder === '') return !isOutside(file)
  return file.startsWith(`${folder}/`)
}

/** Whether a file is outside the root: then it's named by its whole path, like /home/ana/package.json or C:/work/package.json. */
function isOutside(file: string): boolean {
  return /^(?:[a-zA-Z]:)?\//.test(file)
}
