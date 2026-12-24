// Designs' pages loaded out of sight, for the commands (check, shot, inspect): each in a window of its
// own of headless Chromium, driven over the DevTools pipe (cdp.ts) as the pictures are, at its frame's
// size and in its system mode, a story's window as tall as its size while it builds itself, then
// fitted to its page as the canvas fits it (fit.ts). The inspector (core/inspector.ts) is added to
// each page to measure it from inside, and the facts the browser sees from outside (exceptions,
// console errors, failed requests) are gathered as it loads.
//
// PAGE_TABS pages load at once, each in a window that shows one page after another (openWindow says
// why). A browser just opened loads its first page alone, with three times as long: the server's first
// requests compile the modules and optimize the dependencies, and may reload the page. The browser
// quits after a while with no page to load. One that quits by itself fails the pages it had, and the
// next page opens another.

import { availableParallelism, cpus } from 'node:os'
import type { FailedRequest, Note, PageFacts } from '../core/checks.ts'
import { buildHeightOf, startHeightOf } from '../core/fit.ts'
import { INSPECTOR_GLOBAL, type Inspector } from '../core/inspector.ts'
import { LOAD_MS } from '../core/pictures.ts'
import type { Design, Rect } from '../core/types.ts'
import { findBrowser, launchBrowser, type FoundBrowser, type RunningBrowser } from './browser.ts'
import type { Cdp, CdpMessage } from './cdp.ts'
import { fitWindow } from './fit.ts'

/**
 * How many pages load at once by default, each in a window: one for each core, 8 at most. A page spends
 * most of its time waiting for it to settle, so its window keeps at most half a core busy, and one for
 * each core leaves room for the server and whatever else the machine runs. Past 8, a window saves less
 * time than the memory its page holds is worth: on 16 cores, with other work running, a check of 384
 * frames took 67 s with 8 at once and 53 s with 16, while the browser's memory peaked at 1.3 GB and 2 GB
 * (issue #26). The canvas's pictures take fewer (PICTURE_MAKERS in makers.ts): the canvas shares the
 * machine with the browser it's open in.
 */
export const PAGE_TABS = pageTabs(availableParallelism?.() ?? cpus().length)

/** How many pages load at once on a machine with this many cores. */
export function pageTabs(cores: number): number {
  return Math.max(1, Math.min(8, cores))
}

/** How long the browser stays open with no page to load. */
const IDLE_MS = 60_000
/** How long a browser has to open and answer. */
const OPEN_MS = 30_000
/** A new browser's first page has this many times as long to load. */
const FIRST_TIMES = 3
/** How long a call into the page, or a picture of it, has to answer, but for settle, which has what's left of the load's time. */
const CALL_MS = 15_000
/** How long a page that didn't load in time has to say its height. */
const LATE_MS = 2000
/** The tallest a page grows: Chromium draws nothing taller. */
const MAX_HEIGHT = 16_384
/** Where Melzin's frames say how far they've got, as open.ts reads it. */
const STATUS = 'data-melzin-status'
/** How the DevTools protocol says that the page an evaluation ran in went away. */
const LEFT = /navigated or closed|context was destroyed|Cannot find (default )?(execution )?context/i
/**
 * How Chromium says that a connection was cut while it was used. It cuts them all, those to this machine too, as
 * the machine's network changes: a container starts, or a VPN connects. That says nothing of the page.
 */
const CUT = /^net::ERR_(?:NETWORK_CHANGED|NETWORK_IO_SUSPENDED|CONNECTION_RESET|CONNECTION_CLOSED|EMPTY_RESPONSE)$/
/** How long after a connection was cut its page loads again, and then twice as long each time: what cut it may cut a few in a row. */
const AGAIN_MS = 250
/** How many times a page loads again, for that or by itself. One that goes on is checked as it is. */
const MOST_AGAIN = 3

/** Chromium's names, as the report says them: Chrome 142. */
const SHORT_NAMES: Readonly<Record<string, string>> = { 'Google Chrome': 'Chrome', 'Microsoft Edge': 'Edge', Chromium: 'Chromium' }

export interface PagesOptions {
  /** The browser to open the pages in; null for none. Default: found (MELZIN_BROWSER, else the PATH). */
  browser?: FoundBrowser | null
  /** Where the server listens: like http://127.0.0.1:4321/ */
  origin(): string
  /** The inspector's source (dist/canvas/client/inspector.js), read once. */
  inspector(): string
  /** Tabs at once. Default: PAGE_TABS. */
  tabs?: number
  /** How long the browser stays open with no page to load. Default: a minute. */
  idleMs?: number
  /** How long a call into a page, or a picture of it, has to answer once it has loaded. Default: 15 s. */
  callMs?: number
}

export interface OpenOptions {
  /** The system's light or dark mode: the design's scheme, else light, as for the pictures. */
  scheme?: 'light' | 'dark'
  /** The longest the page has to load and settle. Default LOAD_MS; a new browser's first page gets 3 times as long. */
  timeoutMs?: number
  /** A design without a height of its own grows to its page's height, then settles again, as on the canvas. Default: true. */
  grow?: boolean
  signal?: AbortSignal
}

export interface OpenPage {
  design: Design
  /** What the browser saw, up to now. */
  facts: PageFacts
  /** The frame's size now: the design's width, and its height after growing. */
  width: number
  height: number
  /** Calls one of the inspector's functions in the page, awaited, and returns the result by value. */
  call<K extends keyof Inspector>(name: K, ...args: Parameters<Inspector[K]>): Promise<Awaited<ReturnType<Inspector[K]>>>
  /** A PNG of part of the page, in CSS px, at a scale. */
  screenshot(clip: Rect, scale: number): Promise<Uint8Array>
  /** Makes the frame this tall, and waits for the page to answer. */
  resize(height: number): Promise<void>
}

export interface Pages {
  /** Tabs open at once. */
  readonly tabs: number
  /** Like "Chrome 142", once the browser is open. Throws NoBrowser when there's none it can drive. */
  browser(): Promise<string>
  /** Loads the design in a window of its own once one is free, runs `use` on it, then leaves the window for the next page. */
  use<T>(design: Design, options: OpenOptions, use: (page: OpenPage) => Promise<T>): Promise<T>
  close(): Promise<void>
}

/** The pages openPages loads, which count the windows they open. */
export interface WindowPages extends Pages {
  /** The windows opened: one for each tab, and another for each page that didn't answer, whose window closed. */
  opened(): number
}

/** There's no browser to drive: none found, MELZIN_BROWSER=none, or only Firefox. Exit 2 in the command. */
export class NoBrowser extends Error {
  override name = 'NoBrowser'
}

/**
 * A page didn't answer in time. While it loads, that's caught, and the page is checked as it is;
 * after, a call into it or a picture of it throws this, saying what the page was asked.
 */
export class TimeUp extends Error {
  override name = 'TimeUp'
}

/** What each of the inspector's functions asks of a page, for when it doesn't answer. */
const ASKED: Readonly<Record<keyof Inspector, string>> = {
  settle: 'to settle',
  contentHeight: 'for its height',
  contentIn: 'for its height in a window that tall',
  changed: 'whether it changed',
  openIn: "for what's open in it",
  overBottom: "for what's open over it",
  holdPlaces: "to hold what's anchored in it",
  sized: "for its window's height",
  said: 'for its status',
  ask: 'for what its frame answers',
  check: "what's wrong in it",
  inspect: 'for its elements',
  shootBox: 'for the box to shoot',
}

/** The browser open now. */
interface Browsing {
  running: RunningBrowser
  cdp: Cdp
  /** Like "Chrome 142". */
  version: string
  /** A page has loaded in it, so the next ones load a few at once. */
  warm: boolean
  /** The windows free for a page, blank again (openWindow). */
  windows: string[]
}

interface Waiter {
  grant(): void
  refuse(error: unknown): void
}

export function openPages(options: PagesOptions): WindowPages {
  const tabs = Math.max(1, Math.floor(options.tabs ?? PAGE_TABS))
  const idleMs = options.idleMs ?? IDLE_MS
  const callMs = options.callMs ?? CALL_MS
  let found: FoundBrowser | null | undefined = options.browser
  let current: Browsing | null = null
  let opening: Promise<Browsing> | null = null
  let closed = false
  /** Tabs open, or about to be. */
  let open = 0
  const waiting: Waiter[] = []
  let opened = 0
  let idle: ReturnType<typeof setTimeout> | undefined
  let source: string | undefined
  const inspector = () => (source ??= options.inspector())

  // A tab for each page waiting, as they come: one at a time until a new browser has loaded a page
  function pump(): void {
    while (waiting.length > 0 && open < (current?.warm ? tabs : 1)) {
      open++
      waiting.shift()!.grant()
    }
  }

  function acquire(signal: AbortSignal | undefined): Promise<void> {
    if (closed) return Promise.reject(new Error('the server stopped'))
    signal?.throwIfAborted()
    return new Promise((resolve, reject) => {
      const stop = () => {
        const at = waiting.indexOf(waiter)
        if (at >= 0) waiting.splice(at, 1)
        reject(signal!.reason)
      }
      const waiter: Waiter = {
        grant() {
          signal?.removeEventListener('abort', stop)
          resolve()
        },
        refuse(error) {
          signal?.removeEventListener('abort', stop)
          reject(error)
        },
      }
      signal?.addEventListener('abort', stop, { once: true })
      waiting.push(waiter)
      pump()
    })
  }

  function release(): void {
    open--
    pump()
    if (open === 0 && waiting.length === 0) idleLater()
  }

  // The browser quits a while after its last page
  function idleLater(): void {
    clearTimeout(idle)
    if (current === null) return
    idle = setTimeout(() => {
      if (open === 0) void quit()
    }, idleMs)
    idle.unref?.()
  }

  function quit(): Promise<void> {
    clearTimeout(idle)
    const browsing = current
    current = null
    return browsing?.running.close() ?? Promise.resolve()
  }

  function openBrowser(): Promise<Browsing> {
    if (closed) return Promise.reject(new Error('the server stopped'))
    if (current !== null) return Promise.resolve(current)
    opening ??= (async () => {
      const browser = found === undefined ? (found = findBrowser()) : found
      if (browser === null) throw new NoBrowser('none was found (MELZIN_BROWSER names one, by its path or its command)')
      if (browser.engine !== 'chromium') throw new NoBrowser(`${browser.name} can't be driven yet (MELZIN_BROWSER names another)`)
      const running = launchBrowser(browser, 'about:blank')
      let product: string
      try {
        if (running.cdp === null) throw new Error('it has no DevTools pipe')
        const cdp = running.cdp
        let timer: ReturnType<typeof setTimeout> | undefined
        product = await Promise.race([
          cdp.send<{ product?: string }>('Browser.getVersion').then((answer) => answer.product ?? ''),
          running.exited.then(({ error, code, signal }) => {
            throw new Error(error?.message ?? (signal ? `it was stopped by ${signal}` : `exit code ${code}`))
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`it didn't answer in ${OPEN_MS / 1000} s`)), OPEN_MS)
          }),
        ]).finally(() => clearTimeout(timer))
      } catch (error) {
        await running.close()
        throw new NoBrowser(`${browser.name} couldn't be opened: ${error instanceof Error ? error.message : String(error)}`)
      }
      if (closed) {
        await running.close()
        throw new Error('the server stopped')
      }
      const browsing: Browsing = { running, cdp: running.cdp, version: nameOf(browser, product), warm: false, windows: [] }
      current = browsing
      void running.exited.then(() => {
        // It quit by itself (a crash): its pages fail, its profile goes, and the next page opens another
        if (current === browsing) current = null
        void running.close()
        pump()
      })
      return browsing
    })().finally(() => {
      opening = null
    })
    return opening
  }

  return {
    tabs,
    opened: () => opened,

    async browser() {
      inspector() // a build without it can't check anything
      const browsing = await openBrowser()
      if (open === 0 && waiting.length === 0) idleLater()
      return browsing.version
    },

    async use(design, openOptions, use) {
      const { signal } = openOptions
      const script = inspector()
      await acquire(signal)
      clearTimeout(idle)
      try {
        const browsing = await openBrowser()
        const first = !browsing.warm
        const timeoutMs = (openOptions.timeoutMs ?? LOAD_MS) * (first ? FIRST_TIMES : 1)
        let target = browsing.windows.pop()
        if (target === undefined) {
          opened++
          target = await openWindow(browsing.cdp)
        }
        const tab = await openTab(browsing.cdp, target, design, {
          url: new URL(design.url, options.origin()).href,
          scheme: openOptions.scheme ?? 'light',
          timeoutMs,
          callMs,
          grow: openOptions.grow ?? true,
          signal,
          inspector: script,
          loaded: () => {
            // Vite has compiled what the pages need: the others load a few at once
            if (current === browsing && !browsing.warm) {
              browsing.warm = true
              pump()
            }
          },
        })
        try {
          return await use(tab.page)
        } finally {
          if (await tab.leave()) browsing.windows.push(target)
        }
      } finally {
        release()
      }
    },

    async close() {
      closed = true
      for (const waiter of waiting.splice(0)) waiter.refuse(new Error('the server stopped'))
      clearTimeout(idle)
      await opening?.catch(() => {})
      await quit()
    },
  }
}

/** "Chrome 142", from the browser found and the version it says, like HeadlessChrome/142.0.7444.59. */
function nameOf(browser: FoundBrowser, product: string): string {
  const major = /\/(\d+)/.exec(product)?.[1]
  const name = SHORT_NAMES[browser.name] ?? (product.split('/')[0]?.replace(/^Headless/, '') || browser.name)
  return major === undefined ? name : `${name} ${major}`
}

interface TabOptions {
  url: string
  scheme: 'light' | 'dark'
  timeoutMs: number
  callMs: number
  grow: boolean
  signal: AbortSignal | undefined
  inspector: string
  /** Called once the page has loaded and settled, or its time ran out. */
  loaded(): void
}

/** A RemoteObject of the DevTools protocol, as much as is read of it here. */
interface Remote {
  type?: string
  subtype?: string
  value?: unknown
  description?: string
}

interface StackTrace {
  callFrames?: { functionName?: string; url?: string; lineNumber?: number; columnNumber?: number }[]
}

interface Evaluated {
  result?: Remote
  exceptionDetails?: { text?: string; exception?: Remote }
}

/**
 * A window for pages to load in, one after another, its tab the only one in it. Headless Chromium runs a
 * page as a browser in front of someone would only in the tab in front of a window: a tab behind
 * another gets fewer animation frames, so its CSS animations and Svelte's transitions run late, and its
 * picture may never come (issue #26). Opening a window costs more than loading a page in one, so each
 * window is used again (openTab's leave).
 *
 * It's ready once it has drawn a frame. The first window of a browser just opened once took 0.7 s to,
 * and until then a page in it gets no animation frames: the inspector, which waits for two before it
 * measures, would measure the page too soon.
 */
async function openWindow(cdp: Cdp): Promise<string> {
  const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', newWindow: true })
  try {
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true })
    try {
      await within(cdp.send('Runtime.evaluate', { expression: 'new Promise((resolve) => requestAnimationFrame(() => resolve(true)))', awaitPromise: true }, sessionId), performance.now() + OPEN_MS)
    } finally {
      await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {})
    }
  } catch {
    // A window that draws nothing: the pages in it say so
  }
  return targetId
}

/**
 * What a tab keeps from page to page, for the next page, forgotten: its session storage and its name.
 * Its history goes with Page.resetNavigationHistory.
 */
const FORGET = 'try { sessionStorage.clear() } catch {} window.name = ""'

/**
 * The design's page loaded in a window (openWindow), and how to leave the window for the next page. A
 * page that doesn't answer when it's left closes its window.
 */
async function openTab(cdp: Cdp, targetId: string, design: Design, options: TabOptions): Promise<{ page: OpenPage; leave(): Promise<boolean> }> {
  const { signal } = options
  let stopHearing = () => {}
  const close = async () => {
    stopHearing()
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {})
  }
  try {
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true })
    const send = <T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}) => cdp.send<T>(method, params, sessionId)

    const facts: PageFacts = { url: options.url, ms: 0, finished: false, reloads: 0, exceptions: [], console: [], log: [], requests: [] }
    /** The pages loaded in the tab, by their main frame's navigations, and the last one whose load event fired. */
    let navigations = 0
    let loadedAt = 0
    /** What each request asked for, and which page asked. */
    const asked = new Map<string, { url: string; type: string; loader: string | undefined }>()
    const failed = new Map<string, FailedRequest>()
    const loaders = new Map<FailedRequest, string | undefined>()
    /** It hasn't loaded yet: a page that has isn't loaded again. */
    let loading = true
    /** Loads the page again in a moment, for something it asked for whose connection was cut. */
    let again: ReturnType<typeof setTimeout> | undefined
    /** The page didn't answer in time once: it's left by closing its window. */
    let stuck = false
    /** The page shown is a blank one, which it leaves for (leave), and what to do once that's loaded. */
    let blank = false
    let left = () => {}
    let wake: (() => void)[] = []
    const changed = () => {
      const waking = wake
      wake = []
      for (const resolve of waking) resolve()
    }

    const record = (requestId: string, request: FailedRequest, loader: string | undefined) => {
      const known = failed.get(requestId)
      if (known !== undefined) {
        Object.assign(known, { ...request, ...known })
        return
      }
      failed.set(requestId, request)
      loaders.set(request, loader)
      facts.requests.push(request)
    }

    stopHearing = cdp.on((message: CdpMessage) => {
      if (message.sessionId !== sessionId) return
      const params = (message.params ?? {}) as Record<string, any>
      switch (message.method) {
        case 'Page.frameNavigated': {
          const frame = params.frame as { parentId?: string; loaderId?: string; url?: string } | undefined
          if (frame === undefined || frame.parentId !== undefined) return
          blank = frame.url === 'about:blank'
          if (blank) return
          clearTimeout(again)
          again = undefined
          navigations++
          if (navigations > 1) {
            // It loaded again by itself: what the page before said went with it
            facts.reloads++
            facts.exceptions = []
            facts.console = []
            facts.log = []
            facts.requests = facts.requests.filter((request) => loaders.get(request) === frame.loaderId)
          }
          changed()
          return
        }
        case 'Page.loadEventFired':
          if (blank) left()
          loadedAt = navigations
          changed()
          return
        case 'Runtime.exceptionThrown':
          facts.exceptions.push(exceptionNote(params.exceptionDetails ?? {}))
          return
        case 'Runtime.consoleAPICalled':
          if (params.type === 'error' || params.type === 'assert') facts.console.push(consoleNote(params.type, params.args ?? [], params.stackTrace))
          return
        case 'Log.entryAdded': {
          const entry = params.entry ?? {}
          if (entry.level === 'error') facts.log.push(note(String(entry.text ?? ''), entry.url, entry.lineNumber, entry.stackTrace, entry.source))
          return
        }
        case 'Network.requestWillBeSent':
          asked.set(String(params.requestId), { url: String(params.request?.url ?? ''), type: String(params.type ?? 'Other'), loader: params.loaderId })
          return
        case 'Network.responseReceived': {
          const status = Number(params.response?.status)
          if (status >= 400) {
            const request = asked.get(String(params.requestId))
            record(String(params.requestId), { url: String(params.response.url ?? request?.url ?? ''), type: String(params.type ?? request?.type ?? 'Other'), status }, request?.loader ?? params.loaderId)
          }
          return
        }
        case 'Network.loadingFailed': {
          const request = asked.get(String(params.requestId))
          const failure = String(params.errorText ?? 'failed')
          record(
            String(params.requestId),
            {
              url: request?.url ?? '',
              type: String(params.type ?? request?.type ?? 'Other'),
              failure,
              ...(params.canceled === true ? { canceled: true } : {}),
            },
            request?.loader,
          )
          if (loading && navigations <= MOST_AGAIN && CUT.test(failure)) again ??= setTimeout(() => void open().catch(() => {}), AGAIN_MS * 2 ** (navigations - 1))
          return
        }
      }
    })

    const open = () => send<{ errorText?: string }>('Page.navigate', { url: options.url })

    /** The promise's value, unless the time runs out first (TimeUp, saying `late`) or the check stops. */
    const step = <T>(promise: Promise<T>, until?: number, late = ''): Promise<T> => {
      const racers: Promise<T>[] = [promise]
      const cleanup: (() => void)[] = []
      if (until !== undefined) {
        racers.push(
          new Promise<never>((_, reject) => {
            const timer = setTimeout(() => {
              stuck = true
              reject(new TimeUp(late))
            }, Math.max(0, until - performance.now()))
            cleanup.push(() => clearTimeout(timer))
          }),
        )
      }
      if (signal !== undefined) {
        racers.push(
          new Promise<never>((_, reject) => {
            const stop = () => reject(signal.reason)
            if (signal.aborted) stop()
            signal.addEventListener('abort', stop, { once: true })
            cleanup.push(() => signal.removeEventListener('abort', stop))
          }),
        )
      }
      return Promise.race(racers).finally(() => {
        for (const each of cleanup) each()
      })
    }

    /** Until `ready()` holds, the time runs out (TimeUp), or the check stops. */
    const until = async (ready: () => boolean, deadline: number) => {
      while (!ready()) {
        if (performance.now() >= deadline) throw new TimeUp()
        await step(new Promise<void>((resolve) => wake.push(resolve)), deadline)
      }
    }

    const evaluate = async (expression: string, deadline: number, late?: string): Promise<unknown> => {
      const answer = await step(send<Evaluated>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), deadline, late)
      if (answer.exceptionDetails !== undefined) {
        const { exception, text } = answer.exceptionDetails
        throw new Error(exception?.description ?? (exception?.value === undefined ? text : String(exception.value)) ?? 'the page threw')
      }
      return answer.result?.value
    }

    const missing = `${INSPECTOR_GLOBAL} is missing`
    /**
     * Calls one of the inspector's functions in the page. In a page loaded anew, the inspector goes in
     * again, unless `anew` is false: then the page loaded while it was building itself or fitted, and
     * it's to start over, from the window it builds itself in (the loop below).
     */
    const call = async <K extends keyof Inspector>(name: K, args: unknown[], deadline: number, late?: string, anew = true): Promise<Awaited<ReturnType<Inspector[K]>>> => {
      const expression = `(() => { const inspector = globalThis[${JSON.stringify(INSPECTOR_GLOBAL)}]; return inspector === undefined ? ${JSON.stringify(missing)} : inspector[${JSON.stringify(name)}](...${JSON.stringify(args)}) })()`
      let value = await evaluate(expression, deadline, late)
      if (value === missing) {
        if (!anew) throw new Error('the page navigated or closed as it was measured')
        await evaluate(options.inspector, deadline, late)
        value = await evaluate(expression, deadline, late)
        if (value === missing) throw new Error("the inspector couldn't be added to the page")
      }
      return value as Awaited<ReturnType<Inspector[K]>>
    }

    /** Until the page has built itself: as long as it says it's still building, while there's time. */
    const settle = async (deadline: number) => {
      for (;;) {
        await call('settle', [], deadline, undefined, false)
        const status = await evaluate(`document.documentElement?.getAttribute(${JSON.stringify(STATUS)}) ?? null`, deadline)
        if (status === null || status === 'ready' || status === 'error') return
        if (performance.now() >= deadline) throw new TimeUp()
      }
    }

    let width = design.width
    const grows = options.grow && design.height === undefined
    const start = startHeightOf(design)
    /** The window it builds itself in: a story's is as tall as its size. */
    const built = grows ? buildHeightOf(design) : start
    let height = built
    const resize = (tall: number) => send('Emulation.setDeviceMetricsOverride', { width, height: tall, deviceScaleFactor: 1, mobile: false })
    /**
     * Fits its window to the page, as the canvas fits a frame, within what Chromium draws, the page
     * settled in each window it's fitted to; `late`, for a page checked as it is, it draws two frames
     * in each instead.
     */
    const fit = async (deadline: number, late = false) => {
      const fitting = {
        call: <K extends keyof Inspector>(name: K, ...args: Parameters<Inspector[K]>) => call(name, args, deadline, undefined, false),
        resize: async (tall: number) => {
          height = tall
          await resize(tall)
        },
        settle: async () => {
          if (late) await call('sized', [height], deadline, undefined, false)
          else await settle(deadline)
        },
      }
      await fitWindow(fitting, start, height, MAX_HEIGHT)
    }

    for (const domain of ['Page', 'Runtime', 'Network', 'Log']) await send(`${domain}.enable`)
    await resize(height)
    await send('Emulation.setEmulatedMedia', { media: '', features: [{ name: 'prefers-color-scheme', value: options.scheme }] })
    await send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await send('Emulation.setScrollbarsHidden', { hidden: true })

    const started = performance.now()
    const deadline = started + options.timeoutMs
    try {
      for (let times = 0; ; times++) {
        const { errorText = '' } = await step(open(), deadline)
        if (errorText === '') break
        // Unless its own connection was cut
        if (!CUT.test(errorText) || times === MOST_AGAIN) throw new Error(`${options.url} couldn't be opened: ${errorText}`)
        await step(new Promise<void>((resolve) => setTimeout(resolve, AGAIN_MS * 2 ** times)), deadline)
      }
      // A page that loads again, by itself (Vite's reload once it has optimized the dependencies) or as a
      // connection of its was cut, settles again
      for (let times = 0; ; times++) {
        // Loading again, it builds itself in the window it built in before
        if (height !== built) {
          height = built
          await resize(height)
        }
        await until(() => navigations > 0 && loadedAt === navigations, deadline)
        const page = navigations
        try {
          await evaluate(options.inspector, deadline)
          await settle(deadline)
          if (grows) await fit(deadline)
          await until(() => again === undefined, deadline)
        } catch (error) {
          if (error instanceof TimeUp || !(navigations !== page || LEFT.test(error instanceof Error ? error.message : ''))) throw error
          // It's loading again: what was asked of it went with the page before
          if (times === MOST_AGAIN) throw new TimeUp()
          await until(() => navigations > page, deadline)
        }
        if (navigations === page || times === MOST_AGAIN) break
      }
      facts.finished = true
    } catch (error) {
      if (!(error instanceof TimeUp)) throw error
      // Checked as it is, fitted from its window now
      if (grows) {
        try {
          await fit(performance.now() + LATE_MS, true)
        } catch {
          // It doesn't answer: as it is
        }
      }
    } finally {
      loading = false
      clearTimeout(again)
      facts.ms = Math.round(performance.now() - started)
    }
    options.loaded()

    const page: OpenPage = {
      design,
      facts,
      get width() {
        return width
      },
      get height() {
        return height
      },
      call: (name, ...args) => call(name, args, performance.now() + options.callMs, noAnswer(ASKED[name], options.callMs)),
      async screenshot(clip, scale) {
        const { data } = await step(
          send<{ data: string }>('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale }, captureBeyondViewport: true, fromSurface: true }),
          performance.now() + options.callMs,
          noAnswer('for its picture', options.callMs),
        )
        return Buffer.from(data, 'base64')
      },
      async resize(tall) {
        height = tall
        await resize(tall)
        await page.call('sized', tall)
      },
    }

    /**
     * Readies the window for the next page as if it had just been opened: the page leaves for a blank
     * one, with what the tab keeps from page to page. A page that doesn't answer closes the window
     * instead: false.
     */
    const leave = async (): Promise<boolean> => {
      try {
        if (stuck) throw new TimeUp()
        const deadline = performance.now() + LATE_MS
        const loaded = new Promise<void>((resolve) => (left = resolve))
        await within(send('Runtime.evaluate', { expression: FORGET }), deadline)
        await within(send('Page.navigate', { url: 'about:blank' }), deadline)
        await within(loaded, deadline)
        await within(send('Page.resetNavigationHistory'), deadline)
        stopHearing()
        await within(cdp.send('Target.detachFromTarget', { sessionId }), deadline)
        return true
      } catch {
        await close()
        return false
      }
    }
    return { page, leave }
  } catch (error) {
    await close()
    throw error
  }
}

/** The promise's value, unless the deadline comes first. */
function within<T>(promise: Promise<T>, deadline: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeUp()), Math.max(0, deadline - performance.now()))
  })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

/** A page that didn't answer in time, and the likely cause: "the page didn't answer in 15 s when asked for its status (…)". */
function noAnswer(asked: string, ms: number): string {
  return `the page didn't answer in ${Math.round(ms / 100) / 10} s when asked ${asked} (is a script in it stuck in a loop?)`
}

/** An exception, as the page would print it: its message with V8's stack, or what was thrown. */
function exceptionNote(details: Record<string, any>): Note {
  const exception = details.exception as Remote | undefined
  const text = String(details.text ?? 'Uncaught')
  // An error's description is its stack, which starts with its name and message
  const message = exception?.subtype === 'error' && typeof exception.description === 'string' ? exception.description : exception === undefined ? text : `${text} ${remoteText(exception)}`
  return note(message, details.url, details.lineNumber, details.stackTrace)
}

/** A console.error or failed console.assert, its arguments as the console prints them. */
function consoleNote(type: string, args: Remote[], stackTrace: StackTrace | undefined): Note {
  const parts = args.map(remoteText)
  // A format string's %s, %d, %o and the like take the arguments after it; %c styles, and prints nothing
  if (args[0]?.type === 'string' && parts.length > 1) {
    let next = 1
    parts[0] = parts[0]!.replace(/%[sdifoOc%]/g, (spec) => {
      if (spec === '%%') return '%'
      if (next >= parts.length) return spec
      const value = parts[next]!
      parts[next++] = ''
      return spec === '%c' ? '' : value
    })
  }
  const message = parts.filter((part, index) => index === 0 || part !== '').join(' ')
  const frame = stackTrace?.callFrames?.[0]
  return note(type === 'assert' ? `Assertion failed: ${message}` : message, frame?.url, frame?.lineNumber, stackTrace)
}

function note(message: string, url: unknown, line: unknown, stackTrace: StackTrace | undefined, source?: unknown): Note {
  const result: Note = { message }
  if (typeof url === 'string' && url !== '') result.url = url
  if (typeof line === 'number') result.line = line + 1
  const stack = stackText(stackTrace)
  if (stack !== '') result.stack = stack
  if (typeof source === 'string') result.source = source
  return result
}

/** A stack as V8 prints one: "    at fn (url:line:column)" a line. */
function stackText(stackTrace: StackTrace | undefined): string {
  return (stackTrace?.callFrames ?? [])
    .map((frame) => {
      const where = `${frame.url ?? ''}:${(frame.lineNumber ?? 0) + 1}:${(frame.columnNumber ?? 0) + 1}`
      return frame.functionName ? `    at ${frame.functionName} (${where})` : `    at ${where}`
    })
    .join('\n')
}

/** A value from the page, as the console prints it. */
function remoteText(remote: Remote): string {
  if (remote.type === 'string') return String(remote.value)
  if (remote.type === 'undefined') return 'undefined'
  if (remote.description !== undefined) return remote.description
  if ('value' in remote) {
    try {
      return JSON.stringify(remote.value)
    } catch {
      return String(remote.value)
    }
  }
  return remote.type ?? ''
}
