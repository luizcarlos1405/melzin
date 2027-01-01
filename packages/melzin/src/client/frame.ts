// Renders one story in its frame: `/__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned`. The
// server's frame module calls `renderFrame` with the story file and the preview file to load. The
// frame mounts the story's component with the merged args inside its decorators, runs `play`, and
// reports where it is on `window.__melzin` and `<html data-melzin-status>`. `window.__melzin` also
// says where an element is written (source.ts), for the canvas to name the element picked, logs the
// callbacks the view calls and the errors (frame-log.ts logs the rest), and has the args, which a
// panel edits while the view is shown, through the <iframe>'s `data-args` or `setEdits`. For the panel's
// controls it says what the view's props can be by their types, which it asks the server when it's asked.
// A story's `play` is written for what the story sets, like a button it clicks by its label, so it runs
// with that, and the edits show once it's done.
//
// The args are deep state from the project's own Svelte, as a parent's `$state` is, and each prop is
// passed as if bound (bound.ts): an edit changes them in place, so the view keeps its own state, and a
// view that changes a prop, or part of one, shows it.
//
// A save renders the story again, in place, through Vite's hot reload: the frame module takes the
// update of every module the story uses, and runs anew with them (Melzin's Svelte doesn't swap
// components in place). Only the frames that use what changed render again, and a stylesheet changes
// in place. A module that takes its own updates, such as a component Svelte swaps with the app's own
// Vite config, reloads the frame instead: the story can't render again with it in place.

import type { Component, mount as svelteMount, tick as svelteTick, unmount as svelteUnmount } from 'svelte'
import {
  ARGS_ATTRIBUTE,
  RELOAD_EVENT,
  STATUS_ATTRIBUTE,
  WITHOUT_ATTRIBUTE,
  type FrameArg,
  type FrameState,
  type FrameStatus,
  type FrameTakes,
  type FrameTry,
  type NewFrameEvent,
  type ReloadEvent,
  type ViteError,
} from '../frame-state.ts'
import type { Change } from '../hostile/change.ts'
import type { StoryOutline } from '../hostile/outline.ts'
import { isPlainObject } from '../plain.ts'
import { TAKES_PATH } from '../routes/paths.ts'
import type { Args, ContextEntries, PlayContext, StoryContext } from '../types.ts'
import { asBound } from './bound.ts'
import { CALLBACK_PROP, eventName, withCallbackLoggers, type CallbackLog } from './callbacks.ts'
import { composeStory, type ComposedStory } from './compose.ts'
import { decorateStory, type Layer } from './decorate.ts'
import { StoryError, describeError, describeLoadError, isResizeNotice } from './errors.ts'
import { sourceOf } from './source.ts'
import { describeArg, revive, showArgs } from './values.ts'

export { storiesFor } from './alternative.ts'

type Module = Record<string, unknown>

export interface FrameOptions {
  /** The project's own Svelte: the frame mounts with it, so there's one Svelte runtime. */
  svelte: { mount: typeof svelteMount; unmount: typeof svelteUnmount; tick: typeof svelteTick }
  /** Melzin's root component (Frame.svelte), compiled by the project's Svelte: `show` puts new layers in place. */
  Frame: Component<{ layer: Layer; onerror: (error: unknown) => void }, FrameExports>
  /** Deep state from the project's Svelte (Frame.svelte's `stateOf`), for the args; without it they're plain. */
  stateOf?: (args: Args) => Args
  /** The story file, from the project's root. */
  file: string
  stories: () => Promise<Module>
  /** Loads the preview file, or null when the project has none. */
  preview: (() => Promise<Module>) | null
  /** The frame module's `import.meta.hot`, without hot reload none: what's updated in the frame. */
  hot?: Hot | undefined
  /** The frame module's address (`import.meta.url`). */
  url?: string
  /** The folder of Melzin's own components, as Svelte names its files: no element is written there for the project. */
  runtime?: string
  /** The `on…` props that aren't there unless the story sets them, where any other gets a logger (callbacks.ts). */
  leftOut?: readonly string[]
}

/** What Frame.svelte exports. */
export interface FrameExports {
  show(layer: Layer): void
}

/** A module that Vite updates in the pages. */
interface Update {
  type: string
  path: string
}

/** What the frame uses of Vite's `import.meta.hot`. */
export interface Hot {
  on(event: 'vite:beforeUpdate' | 'vite:afterUpdate', listener: (payload: { updates: Update[] }) => void): void
  on(event: typeof RELOAD_EVENT, listener: (payload: ReloadEvent) => void): void
  /** Before Vite shows the error over the page. */
  on(event: 'vite:error', listener: (payload: ViteError) => void): void
}

const ROOT_ID = 'melzin-root'
/** A stylesheet's module, as Vite tells it (and a Svelte component's styles, `?svelte&type=style&lang.css`). */
const STYLESHEET = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)/

/** Vite's error over the page, and one less than its z-index. */
const VITES_ERROR = 'vite-error-overlay'
const UNDER_VITES = 99998

/** An error whose message is already the whole report. */
class LoadError extends StoryError {}

declare global {
  interface Window {
    __melzin: FrameState
  }
}

/** The render under way, if any: rendering again stops it where it can. */
let current: AbortController | null = null
/** The options to render the story with next, once the render under way has stopped. */
let next: FrameOptions | null = null
/** The renders under way, one after the other. */
let rendering: Promise<void> | null = null
/** The story mounted, to unmount before rendering it again. */
let mounted: FrameExports | null = null
/** The instant the clock showed when the page started, for a story that stops saying its own. */
let startClock: number | undefined
/** The time zone the page started in: the story's, when it's written in place. */
let startTimeZone: string | undefined
/** The time zone the story set as it last rendered. */
let lastTimeZone: string | undefined
/** The story's export name, from the frame's address as it loaded: a view's `history.pushState` can change the address. */
let storyName: string | undefined
/** The edits to the story's args, by name, as JSON, undefined for one left out: the <iframe>'s attributes', or `setEdits`'. */
let edits: Record<string, unknown> = {}
/** What the view takes, while the server is asked: for whoever else asks meanwhile. */
let asked: Promise<FrameTakes> | null = null
/** The page's own `fetch`, from before a story's files can put another in its place. */
const request = window.fetch.bind(window)
/** The args of the story rendered, once they're made. */
let live: LiveArgs | null = null
/** Whether the frame watches its <iframe>'s `data-args`. */
let watching = false
/** The story's own error of Vite's, or null, while another story's is over it and is about to go. */
let under: Element | null | undefined
/** Whether Vite has told the frame of an error that's this story's, or that can be. */
let hasOwnError = false
/** The story's own error of Vite's, while an update that puts nothing of the story's right is under way. */
let aside: Element | null = null
/** The story as it last rendered, the modules it's composed from, and what it rendered with. */
let shownStory: { story: ComposedStory; stories: Module; preview: Module; options: FrameOptions } | null = null
/** The stylesheets that the story's files stopped importing while the page was open, by their ids. Vite leaves one in the page while another page's story has it. */
const dropped = new Set<string>()
/** The stylesheets that the page had before the save whose files it loads, or before the first of several that come together. */
let beforeSave: Set<Element> | null = null
/** Whether an edit renders the story again, after one that its view couldn't show. */
let byEdit = false
/** What changes the args the story sets, while the check looks for what its view can't hold (hostile.ts). */
let hostile: ((args: Args) => Args) | null = null

/** The args a story's view has, and what changes them. */
interface LiveArgs {
  /** What one is without its edit: what the story sets, and what its play made of that, once it's done. */
  own: Args
  /** What the view gets: deep state, without the callback loggers. */
  args: Args
  /** Whether they have the edits: not while the story's play runs. */
  isEdited: boolean
  /** The `on…` props that aren't there unless the story sets them (FrameOptions.leftOut). */
  leftOut: readonly string[]
  /** Runs the decorators again with the args as they are, and shows what they make, once the story is mounted. */
  redecorate(): void
  /** The view threw as it rendered or in an effect, and Svelte took it out of the page: only another render brings it back. */
  gone: boolean
}

export async function renderFrame(options: FrameOptions): Promise<void> {
  window.addEventListener('pagehide', () => current?.abort(), { once: true })
  window.__melzin.sourceOf = (element) => sourceOf(element, options.runtime)
  window.__melzin.args = currentArgs
  window.__melzin.setEdits = setEdits
  window.__melzin.outline = (main) => outline(main, options.file)
  window.__melzin.renderWith = (changes) => renderWith(changes, options)
  window.__melzin.takes = () => takes(options.file)
  window.__melzin.tries = () => tries(options.file)
  watchEdits()
  if (options.hot !== undefined) {
    const self = moduleOf(options.url ?? '')
    /** Whether the page has asked for the file that an update is of. A component and its styles are two modules of one. */
    const isAsked = ({ path }: Update) => {
      const module = moduleOf(path)
      return module === self || (fileOf(module) !== fileOf(self) && resources().some((asked) => fileOf(asked) === fileOf(module)))
    }
    // Vite takes its error off the page as an update begins, whatever it's of, or loads a page again that opened with one.
    // An update of nothing that this page has asked for puts no mistake of its story's right, so the error is only put aside
    options.hot.on('vite:beforeUpdate', ({ updates }) => {
      dropOther()
      if (!hasOwnError || updates.some(isAsked)) return
      aside = document.querySelector(VITES_ERROR)
      aside?.remove()
    })
    // A module the story uses took its own update in this frame: it reloads. The frame module renders
    // the story again by running anew, and a stylesheet changes the page as it is. But a story that couldn't
    // load has missed one that had a mistake, which Vite updates in other pages alone: its frame reloads too.
    options.hot.on('vite:afterUpdate', ({ updates }) => {
      if (aside !== null) document.body.append(aside)
      aside = null
      const updated = updates.filter(({ type }) => type === 'js-update')
      if (updated.some(({ path }) => moduleOf(path) === self)) return
      const isMissed = window.__melzin.failedWhile === 'loading'
      if (isMissed ? updated.some(isAsked) : updated.some(({ path }) => !STYLESHEET.test(path) && resources().includes(moduleOf(path)))) location.reload()
    })
    options.hot.on(RELOAD_EVENT, ({ files, stylesheet, modules = [] }) => {
      if (modules.some((url) => hasLoaded(window, moduleOf(url)))) location.reload()
      if (!files.includes(options.file)) return
      if (stylesheet !== undefined) dropped.add(stylesheet)
      if (stylesheet === undefined || hasDropped()) location.reload()
    })
    options.hot.on('vite:error', ({ err }) => heardError(err.frames?.includes(options.file) !== false))
  }
  await render(options)
}

/**
 * Vite shows each error over every page open, in place of the one before. One that isn't this story's, as it's in a file
 * that the story doesn't load, goes as soon as it shows, and the story's own that it took the place of comes back.
 */
function heardError(isOwn: boolean): void {
  if (isOwn) {
    under = undefined
    hasOwnError = true
  } else if (under === undefined) {
    under = document.querySelector(VITES_ERROR)
    setTimeout(dropOther)
  }
}

/** Takes the error of another story's off the page, if it shows. */
function dropOther(): void {
  if (under !== undefined) document.querySelector(VITES_ERROR)?.replaceWith(...(under === null ? [] : [under]))
  under = undefined
}

/** The stylesheets that the page's modules import, in the order that counts: each has a <style>, which Vite keeps up to date. */
function stylesheets(): Element[] {
  return [...document.querySelectorAll('style[data-vite-dev-id]')]
}

/** Whether one is for the elements of a component alone, as Svelte makes its own styles, so where it comes among the others doesn't count. */
function isScoped(stylesheet: Element): boolean {
  const areScoped = (rules: Iterable<CSSRule>): boolean =>
    [...rules].every((rule) => {
      if (rule instanceof CSSStyleRule) return rule.selectorText.split(',').every((selector) => selector.includes('.svelte-'))
      if (rule instanceof CSSKeyframesRule) return rule.name.startsWith('svelte-')
      return rule instanceof CSSGroupingRule && areScoped(rule.cssRules)
    })
  return areScoped((stylesheet as HTMLStyleElement).sheet?.cssRules ?? [])
}

/** Whether the page has one that the story's files no longer import. */
function hasDropped(): boolean {
  return stylesheets().some((stylesheet) => dropped.has(stylesheet.getAttribute('data-vite-dev-id') ?? ''))
}

/**
 * Renders the story, again if it was already: once the render under way has stopped, so a `play`
 * still running (which nothing can stop) doesn't act on the new one. Saves that come meanwhile
 * render it once, with the latest modules.
 */
function render(options: FrameOptions): Promise<void> {
  next = options
  current?.abort()
  rendering ??= (async () => {
    while (next !== null) {
      const latest = next
      next = null
      await renderStory(latest)
    }
    rendering = null
  })()
  return rendering
}

async function renderStory(options: FrameOptions): Promise<void> {
  const frame = window.__melzin
  const exportName = (storyName ??= new URLSearchParams(location.search).get('story') ?? '')
  const pageClock = (startClock ??= frame.now)
  const isFirst = frame.render === 0
  if (isFirst) startTimeZone = frame.timeZone
  const abort = new AbortController()
  current = abort
  const { signal } = abort
  // The story before goes, with what it said and heard
  if (mounted !== null) {
    const before = mounted
    mounted = null
    void Promise.resolve(options.svelte.unmount(before)).catch(() => {}) // it may have failed half-built
  }
  live = null
  asked = null // a save can have changed them
  document.getElementById(ROOT_ID)?.replaceChildren()
  for (const shown of document.querySelectorAll('melzin-error')) shown.remove()
  frame.status = 'loading'
  frame.error = undefined
  frame.failedWhile = undefined
  frame.errors = []
  document.documentElement.setAttribute(STATUS_ATTRIBUTE, 'loading')
  // A save's modules run at the instant and in the time zone the page's first did, whatever the story before set
  frame.setClock(pageClock)
  frame.setTimeZone?.(startTimeZone)
  // The log goes on through a save, which it marks
  frame.render += 1
  if (frame.render > 1) record(byEdit ? { type: 'render', edit: true } : { type: 'render' })
  byEdit = false

  const setStatus = (status: FrameStatus) => {
    if (signal.aborted || frame.status === 'error') return
    frame.status = status
    document.documentElement.setAttribute(STATUS_ATTRIBUTE, status)
  }
  const fail = (error: unknown) => {
    if (signal.aborted) return
    const message = describeError(error)
    frame.errors.push(message)
    record({ type: 'error', message })
    if (frame.status === 'error' || frame.status === 'ready') {
      console.error(`[melzin] ${message}`)
      return
    }
    frame.failedWhile = frame.status
    frame.error = message
    setStatus('error')
    showError(message, error instanceof LoadError)
    console.error(`[melzin] ${message}`)
  }
  // Errors outside the boundary: in event handlers, timers, promises nobody awaited, and in modules
  // the story file loads. Before the story is ready they stop it; after, they're still recorded.
  const onError = (event: ErrorEvent) => {
    if (!isResizeNotice(event)) fail(event.error ?? event.message)
  }
  window.addEventListener('error', onError, { signal })
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => fail(event.reason), { signal })
  // A function, so TypeScript doesn't take the status as fixed while `fail` can change it. A render
  // that's to be done again stops too.
  const stopped = () => frame.status === 'error' || signal.aborted

  try {
    let stories: Module
    let preview: Module
    if (!isFirst) beforeSave ??= new Set(stylesheets())
    try {
      // The preview's first: its styles come before those of the view, as an app loads its own before its views', so
      // of two rules alike the view's wins, whichever takes longer to load
      preview = (await options.preview?.()) ?? {}
      if (signal.aborted) return
      stories = await options.stories()
    } catch (error) {
      fail(new LoadError(describeLoadError(error)))
      return
    }
    if (signal.aborted) return
    // A stylesheet that a save had them load comes after all that were there, though they may import it before one of
    // those. And one that they no longer import can have been on its way as the page heard of that. The page starts again
    const isOutOfOrder = stylesheets().some((stylesheet) => beforeSave?.has(stylesheet) === false && !isScoped(stylesheet))
    if (isOutOfOrder || hasDropped()) {
      location.reload()
      return
    }
    beforeSave = null
    // One that Vite showed as the page opened, before the frame could hear whose it is, is another's: this story's files have loaded
    if (!hasOwnError) document.querySelector(VITES_ERROR)?.remove()
    const story = composeStory({ file: options.file, exportName, stories, preview })
    // A save set another time zone: the page's modules made their local times in the one before, so they all run anew
    if (!isFirst && story.timeZone !== lastTimeZone) {
      location.reload()
      return
    }
    lastTimeZone = story.timeZone
    document.title = `${story.name} · ${story.title}`
    frame.story = { id: story.id, file: story.file, story: story.exportName, name: story.name, title: story.title }

    // The render starts from the story's own time zone and clock and a fresh seed, whatever the modules used.
    frame.setTimeZone?.(story.timeZone)
    frame.setClock(story.now === undefined ? pageClock : new Date(story.now).getTime())
    frame.reseed(frame.seed)

    const root = document.getElementById(ROOT_ID)
    if (root === null) throw new Error(`The frame has no #${ROOT_ID} to render into.`)
    // A fullscreen story is a screen: its boxes are laid out as the body's own, as a host that mounts
    // the view in <body> lays them out. So a view that fills the window with `height: 100%`, under the
    // project's `html, body { height: 100% }`, fills its frame, as does one a body lays out as a column
    // or a grid. Any other story is as tall as it renders, in a box of the frame's: there, a card that
    // fills its cell with `height: 100%` isn't as tall as the window.
    root.style.display = story.parameters.layout === 'fullscreen' ? 'contents' : ''
    edits = editsOfFrame() ?? edits
    shownStory = { story, stories, preview, options }
    const own = hostile?.(story.args) ?? story.args
    const { leftOut = [], stateOf = (plain: Args) => plain } = options
    const isEdited = story.play === undefined
    const args = stateOf(isEdited ? edited(own, leftOut) : { ...own })
    const context = storyContext(story, root, signal, args, leftOut, (prop, callArgs) => {
      const name = eventName(prop)
      if (!signal.aborted) record({ type: 'call', name, prop, args: callArgs, shown: showArgs(callArgs) })
      console.info(`[melzin] ${name}`, ...callArgs)
    })
    let shown: FrameExports | null = null
    const now: LiveArgs = (live = {
      own,
      args,
      isEdited,
      leftOut,
      gone: false,
      redecorate: () => {
        if (shown === null || signal.aborted) return
        try {
          shown.show(decorateStory(context, story.decorators))
        } catch (error) {
          fail(error)
        }
      },
    })
    const lose = (error: unknown) => {
      now.gone = true
      fail(error)
      // `fail` shows what stops a story. Its view can go later too, as an edit or a click changes it
      if (!signal.aborted && frame.status === 'ready') showError(describeError(error))
    }
    const layer = decorateStory(context, story.decorators)
    const svelteContext = story.context === undefined ? undefined : contextMap(typeof story.context === 'function' ? story.context(context) : story.context)

    setStatus('rendering')
    shown = mounted = options.svelte.mount(options.Frame, {
      target: root,
      props: { layer, onerror: lose },
      ...(svelteContext === undefined ? {} : { context: svelteContext }),
    })
    await options.svelte.tick()
    // Laying the page out starts loading the fonts it uses, so `fonts.ready` waits for them.
    document.body.getBoundingClientRect()
    await document.fonts?.ready
    if (stopped()) return

    if (story.play !== undefined) {
      setStatus('playing')
      const { play, updated } = await playContext(context, now, options.svelte.tick)
      await story.play(play)
      if (stopped()) return
      now.own = played(now, updated)
      now.isEdited = true
      if (Object.keys(edits).length > 0) {
        setStatus('rendering')
        for (const name of Object.keys(edits)) setArg(now, name)
        now.redecorate()
        await options.svelte.tick()
        if (stopped()) return
      }
    }
    setStatus('ready')
  } catch (error) {
    fail(error)
  }
}

/** What the story has, as data: null for one that isn't its file's main one, with no limits to hold it to. */
async function outline(main: string, file: string): Promise<StoryOutline | null> {
  if (shownStory === null) return null
  const { story, stories, preview } = shownStory
  // Most of them, which needn't load more to say so
  if (story.exportName !== main && story.limits.file === undefined && story.limits.own === undefined) return null
  const { outlineOf } = await import('./hostile.ts')
  return outlineOf(story, { file, stories, preview }, main, document)
}

/** Renders the story again, in place, with changes to the args it sets: with none, as it is. Whether that says something of its view. */
async function renderWith(changes: readonly Change[], options: FrameOptions): Promise<boolean> {
  const { renderChanged } = await import('./hostile.ts')
  if (shownStory === null) return false
  return renderChanged(shownStory.story.args, changes, async (change) => {
    hostile = change
    await render(options)
    return window.__melzin.error
  })
}

/** What the view takes, as the server reads its files now: a save can change its types and nothing that renders. */
function takes(file: string): Promise<FrameTakes> {
  if (asked !== null) return asked
  const nothing: FrameTakes = { keys: [] }
  const asking = request(`${TAKES_PATH}?file=${encodeURIComponent(file)}`)
    .then(async (response) => (response.ok ? ((await response.json()) as FrameTakes) : nothing))
    .catch(() => nothing) // the server is gone
  asked = asking
  void asking.then(() => {
    if (asked === asking) asked = null
  })
  return asking
}

/** What to try the view with. */
async function tries(file: string): Promise<FrameTry[]> {
  const [{ outlineOf, triesWith }, known] = await Promise.all([import('./hostile.ts'), takes(file)])
  if (shownStory === null) return []
  const { story, stories, preview } = shownStory
  // Each with all there is to try, as the check does with its file's main one
  const outline = outlineOf(story, { file, stories, preview }, story.exportName, document)
  return outline === null ? [] : triesWith(story, outline, known, live?.args ?? story.args)
}

/** A module as Vite names it, whatever the browser asked for: its path and query, but for the time Vite adds to the address after an update. */
function moduleOf(url: string): string {
  try {
    const address = new URL(url, location.href)
    address.searchParams.delete('t')
    address.searchParams.delete('import')
    return `${address.pathname}${address.search}`
  } catch {
    return url
  }
}

/** The file that a module is from. */
function fileOf(module: string): string {
  return module.replace(/\?.*$/s, '')
}

/** The modules that a page has asked for, those that failed too (the probe keeps the list of everything it loaded). */
function resources(win: Window = window): string[] {
  return win.performance.getEntriesByType('resource').map((entry) => moduleOf(entry.name))
}

/** Whether a page has loaded a module, or one in its iframes has. */
function hasLoaded(win: Window, module: string): boolean {
  try {
    if (resources(win).includes(module)) return true
  } catch {
    return false // another site's page
  }
  return Array.from({ length: win.length }, (_, at) => win[at]!).some((inner) => hasLoaded(inner, module))
}

function storyContext(story: ComposedStory, canvasElement: HTMLElement, abortSignal: AbortSignal, args: Args, leftOut: readonly string[], log: CallbackLog): StoryContext {
  return {
    id: story.id,
    name: story.name,
    title: story.title,
    args: withCallbackLoggers(asBound(args), log, leftOut),
    parameters: story.parameters,
    component: story.component,
    canvasElement,
    viewMode: 'story',
    globals: {},
    loaded: {},
    argTypes: {},
    abortSignal,
  }
}

/** What a play gets, and the args it updates as it runs. */
async function playContext(context: StoryContext, { own, args, redecorate }: LiveArgs, tick: () => Promise<void>): Promise<{ play: PlayContext; updated: Args }> {
  const { within, userEvent } = await import('./testing.ts')
  const updated: Args = {}
  const play = {
    ...context,
    canvas: within(context.canvasElement),
    userEvent: userEvent.setup(),
    step: async (label: string, run: (context: PlayContext) => unknown) => {
      console.info(`[melzin] step: ${label}`)
      await run(play)
    },
    updateArgs: (changes: Args) => {
      if (!isPlainObject(changes)) throw new StoryError('updateArgs takes an object of args, by name: updateArgs({ question: "Lunch?" }).')
      for (const [name, value] of Object.entries(changes)) args[name] = updated[name] = value
      redecorate()
      return tick()
    },
    resetArgs: (names: string[] = [...Object.keys(args), ...Object.keys(own)]) => {
      for (const name of names) {
        delete updated[name]
        if (Object.hasOwn(own, name)) args[name] = own[name]
        else delete args[name]
      }
      redecorate()
      return tick()
    },
  } as PlayContext
  play.context = play
  return { play, updated }
}

/**
 * What a story's args are once its play has run, for an edit to go back to: what the play updated, and the texts,
 * numbers and the like that its view set as the play used it. What's in a list or an object is the story's again.
 */
function played({ own, args }: LiveArgs, updated: Args): Args {
  const isSimple = (value: unknown) => value === null || (typeof value !== 'object' && typeof value !== 'function')
  return { ...own, ...Object.fromEntries(Object.entries(args).filter(([, value]) => isSimple(value))), ...updated }
}

/**
 * Whether an edit can't set an arg, as it's a callback, which JSON can't hold: an `on…` prop that the story
 * sets to a function, or doesn't set, but for one that isn't a callback by its type, like `online`.
 */
function isCallback(name: string, own: Args, leftOut: readonly string[]): boolean {
  return CALLBACK_PROP.test(name) && (own[name] === undefined ? !leftOut.includes(name) : typeof own[name] === 'function')
}

/** The args as the view gets them: what the story sets, with the edits over it, but for those of callbacks. */
function edited(own: Args, leftOut: readonly string[]): Args {
  const args = { ...own }
  for (const name of Object.keys(edits)) if (!isCallback(name, own, leftOut)) putEdit(args, name, own)
  return args
}

/** Sets an arg to its edit, else to what it is without one, else to nothing. */
function setArg({ args, own, leftOut }: LiveArgs, name: string): void {
  if (Object.hasOwn(edits, name) && !isCallback(name, own, leftOut)) putEdit(args, name, own)
  else if (Object.hasOwn(own, name)) args[name] = own[name]
  else delete args[name]
}

/** Sets an arg to its edit, or leaves it out. */
function putEdit(args: Args, name: string, own: Args): void {
  if (edits[name] === undefined) delete args[name]
  else args[name] = revive(edits[name], own[name])
}

/** Whether an arg is as its edit sets it still, or it's a callback's, which sets nothing. */
function isAsEdited({ args, own, leftOut }: LiveArgs, name: string): boolean {
  if (isCallback(name, own, leftOut)) return true
  if (edits[name] === undefined) return !Object.hasOwn(args, name)
  const { json } = describeArg(name, args[name], true)
  return json !== undefined && sameJson(JSON.parse(json), edits[name])
}

/**
 * Sets the edits to the story's args: those that changed take their new value, and those no longer
 * edited go back to the story's. The others stay as they are, with what the view did to them, until
 * the same edits are set again. While the story's play runs, they wait for it.
 */
function setEdits(next: Record<string, unknown>): void {
  if (!isPlainObject(next)) throw new TypeError('setEdits takes an object of args, by name: setEdits({ question: "Lunch?" }).')
  const before = edits
  edits = { ...next }
  const now = live
  if (now === null || !now.isEdited) return
  const names = [...new Set([...Object.keys(before), ...Object.keys(edits)])]
  const others = names.filter((name) => !Object.hasOwn(before, name) || !Object.hasOwn(edits, name) || !sameJson(before[name], edits[name]))
  const changed = others.length > 0 ? others : names.filter((name) => !isAsEdited(now, name))
  if (changed.length === 0) return
  for (const name of changed) setArg(now, name)
  if (!now.gone && window.__melzin.status !== 'error') now.redecorate()
  else if (shownStory !== null) {
    byEdit = true
    void render(shownStory.options)
  }
}

function sameJson(one: unknown, other: unknown): boolean {
  try {
    return JSON.stringify(one) === JSON.stringify(other)
  } catch {
    return false
  }
}

/** The story's args as they are now, for a panel: an edit, what the story sets, or what the view did to them. */
function currentArgs(): FrameArg[] {
  if (live === null) return []
  const { args, own, leftOut } = live
  return Object.keys(args).map((name) => {
    const isEdited = Object.hasOwn(edits, name) && !isCallback(name, own, leftOut)
    return describeArg(name, args[name], isEdited, isEdited && !Object.hasOwn(own, name))
  })
}

/** The edits the frame's <iframe> sets with `data-args` and `data-without`, or undefined when it has neither. */
function editsOfFrame(): Record<string, unknown> | undefined {
  const element = frameElement()
  const set = attributeOf(element, ARGS_ATTRIBUTE, 'an object of args as JSON', isPlainObject)
  const without = attributeOf(element, WITHOUT_ATTRIBUTE, 'a list of args by name as JSON', isNames)
  if (set === undefined && without === undefined) return undefined
  return { ...set, ...Object.fromEntries((without ?? []).map((name) => [name, undefined])) }
}

const isNames = (value: unknown): value is string[] => Array.isArray(value) && value.every((name) => typeof name === 'string')

/** What an attribute of the frame's <iframe> says as JSON, when it's what it should be. */
function attributeOf<T>(element: Element | null, name: string, what: string, is: (value: unknown) => value is T): T | undefined {
  const text = element?.getAttribute(name)
  if (text === null || text === undefined) return undefined
  try {
    const parsed: unknown = JSON.parse(text)
    if (is(parsed)) return parsed
  } catch {
    // Said below
  }
  console.warn(`[melzin] The frame's ${name} isn't ${what}, so the story's args show as it sets them: ${text}`)
  return undefined
}

/** Edits the args as the frame's <iframe> changes its `data-args` and `data-without`, once. */
function watchEdits(): void {
  const element = frameElement()
  if (watching || element === null) return
  watching = true
  new MutationObserver(() => setEdits(editsOfFrame() ?? {})).observe(element, { attributes: true, attributeFilter: [ARGS_ATTRIBUTE, WITHOUT_ATTRIBUTE] })
}

/** The <iframe> the frame is in, when the page around it is on this site. */
function frameElement(): Element | null {
  try {
    return window.frameElement
  } catch {
    return null
  }
}

function record(event: NewFrameEvent): void {
  window.__melzin.record?.(event)
}

function contextMap(entries: ContextEntries): Map<unknown, unknown> {
  if (entries instanceof Map) return entries
  if (entries !== null && typeof entries === 'object' && !Array.isArray(entries)) {
    return new Map(Reflect.ownKeys(entries).map((key) => [key, (entries as Record<PropertyKey, unknown>)[key]]))
  }
  throw new StoryError("context in the preview file isn't a Map or an object of contexts, nor a function that returns one.")
}

/**
 * Shows the error over the frame, in a shadow root, so the project's styles can't hide it. It covers
 * the window and grows the page with it, so the canvas, which makes a frame as tall as its page,
 * shows all of it. `isVites`: it's under Vite's own message, which says why.
 */
function showError(message: string, isVites = false): void {
  const host = document.createElement('melzin-error')
  host.setAttribute('role', 'alert')
  const shadow = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = `
    :host { all: initial; position: absolute; top: 0; left: 0; right: 0; min-height: 100vh; z-index: ${isVites ? UNDER_VITES : 2147483647}; display: flow-root; background: #fff8eb; color: #1c1007; }
    div { box-sizing: border-box; margin: 16px; padding: 14px 16px; border: 1px solid #d97706; border-radius: 10px; background: #fff3d6; }
    strong { display: block; margin-bottom: 8px; font: 600 14px/1.4 system-ui, sans-serif; color: #6b3410; }
    pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: 12.5px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
    @media (prefers-color-scheme: dark) {
      :host { background: #1c1007; color: #fff3d6; }
      div { background: #2a1a0c; border-color: #d97706; }
      strong { color: #f59e0b; }
    }
  `
  const box = document.createElement('div')
  const heading = document.createElement('strong')
  heading.textContent = "This story couldn't render"
  const text = document.createElement('pre')
  text.textContent = message
  box.append(heading, text)
  shadow.append(style, box)
  document.body.append(host)
}
