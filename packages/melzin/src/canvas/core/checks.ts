// What `melzin check` finds in a design's page, framework-free: the same for stories and HTML
// designs. A problem has a level (an error, a broken layout, or a note, which doesn't fail the check)
// and a kind, which says what its other fields are. The report lists problems in KINDS' order.
// Kinds will come later (isolation rules, drift from the baselines): whatever reads problems has to
// take kinds it doesn't know, by their level.
//
// The page's facts are what the browser saw of it from outside: its exceptions, console errors and
// failed requests, as the server's pages (server/pages.ts) gather them.

export type Level = 'error' | 'layout' | 'note'
export const LEVELS: readonly Level[] = ['error', 'layout', 'note']

export const KINDS = [
  'file',
  'blank',
  'timeout',
  'check',
  'module',
  'story',
  'script',
  'console',
  'element',
  'missing',
  'icon',
  'load',
  'font',
  'beyond',
  'cut',
  'spill',
  'below',
  'contrast',
] as const
export type Kind = (typeof KINDS)[number]

export type Problem =
  /** A story file Melzin can't read, or a size or theme it names that isn't there. */
  | { level: 'error'; kind: 'file'; message: string }
  /** The page shows nothing. */
  | { level: 'error'; kind: 'blank' }
  /** Still loading after `seconds`: checked as it was. */
  | { level: 'error'; kind: 'timeout'; seconds: number }
  /** It couldn't be checked: the browser failed, say. */
  | { level: 'error'; kind: 'check'; message: string }
  /** A module didn't load: Vite's reason, with the file from the root. */
  | { level: 'error'; kind: 'module'; file: string; line?: number; column?: number; message: string; plugin?: string }
  /** The story failed: while loading, rendering or playing. `source`: the first project file in its stack. */
  | { level: 'error'; kind: 'story'; while: 'loading' | 'rendering' | 'playing'; message: string; source?: string }
  | { level: 'error'; kind: 'script'; message: string; source?: string; count?: number }
  | { level: 'error'; kind: 'console'; message: string; count?: number }
  /** A custom element nothing defines. */
  | { level: 'error'; kind: 'element'; tag: string }
  /** A 404 from the page's own server. */
  | { level: 'error'; kind: 'missing'; path: string; type: string; count?: number }
  /** A sprite's <use href> that finds nothing. */
  | { level: 'error'; kind: 'icon'; path?: string; id: string; count?: number }
  /** Any other request that failed: another status, or a network error. */
  | { level: 'error'; kind: 'load'; url: string; type: string; failure: string; count?: number }
  | { level: 'error'; kind: 'font'; family: string }
  /** Content past the frame's right edge. */
  | { level: 'layout'; kind: 'beyond'; frame: number; elements: { selector: string; right: number }[]; more?: number }
  /** Text cut off by overflow: hidden. */
  | { level: 'layout'; kind: 'cut'; selector?: string; overflow?: string; text?: string; count?: number; more?: number }
  /** Text out of its box. */
  | { level: 'layout'; kind: 'spill'; selector?: string; text?: string; count?: number; more?: number }
  /** Content below a frame with a height of its own. */
  | { level: 'note'; kind: 'below'; bottom: number; frame: number }
  /** Text too close in color to its background, by WCAG AA. */
  | {
      level: 'note'
      kind: 'contrast'
      ratio?: number
      needs?: number
      color?: string
      background?: string
      selector?: string
      text?: string
      unmeasured?: boolean
      count?: number
      more?: number
    }

/** What the page checks find, in the page: the kinds from blank, element, icon and font to contrast. */
export type InPageProblem = Extract<Problem, { kind: 'blank' | 'element' | 'icon' | 'font' | 'beyond' | 'cut' | 'spill' | 'below' | 'contrast' }>

/** Something the page said: an exception, a console error, a log entry. */
export interface Note {
  message: string
  url?: string
  line?: number
  stack?: string
  /** A log entry's: what said it, as the DevTools protocol names it (network, security, javascript…). */
  source?: string
}

export interface FailedRequest {
  url: string
  /** What asked for it, as the DevTools protocol says: Script, Stylesheet, Image, Font… */
  type: string
  /** Its status, when it answered 400 or more. */
  status?: number
  /** Why it failed, when it didn't answer: net::ERR_NAME_NOT_RESOLVED… */
  failure?: string
  /** The page stopped asking for it: it went, or no longer needed it. */
  canceled?: boolean
}

/** What the browser saw of a page, from outside it. */
export interface PageFacts {
  url: string
  /** From navigating to settled. */
  ms: number
  /** It loaded and settled in time. */
  finished: boolean
  /** It loaded again by itself while loading: Vite's reload after optimizing dependencies, or a save. */
  reloads: number
  /** Runtime.exceptionThrown */
  exceptions: Note[]
  /** Runtime.consoleAPICalled: error and assert */
  console: Note[]
  /** Log.entryAdded: level error */
  log: Note[]
  /** Network.loadingFailed, and responses with a status of 400 or more */
  requests: FailedRequest[]
}

/**
 * Where a problem goes in the report: by level, then by kind in KINDS' order. A kind this doesn't know
 * goes after the known ones of its level, and a level it doesn't know after the notes.
 */
export function problemOrder(problem: { level: string; kind: string }): number {
  const level = LEVELS.indexOf(problem.level as Level)
  const kind = KINDS.indexOf(problem.kind as Kind)
  return (level < 0 ? LEVELS.length : level) * (KINDS.length + 1) + (kind < 0 ? KINDS.length : kind)
}
