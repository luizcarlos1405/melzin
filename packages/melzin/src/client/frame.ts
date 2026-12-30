// Renders one story in its frame: `/__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned`. The
// server's frame module calls `renderFrame` with the story file and the preview file to load. The
// frame mounts the story's component with the merged args inside its decorators, runs `play`, and
// reports where it is on `window.__melzin` and `<html data-melzin-status>`. `window.__melzin` also
// says where an element is written (source.ts), for the canvas to name the element picked, logs the
// callbacks the view calls and the errors (frame-log.ts logs the rest), and has the args, which a
// panel edits while the view is shown, through the <iframe>'s `data-args` or `setEdits`.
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
import { ARGS_ATTRIBUTE, STATUS_ATTRIBUTE, type FrameArg, type FrameState, type FrameStatus, type NewFrameEvent } from '../frame-state.ts'
import type { Change } from '../hostile/change.ts'
import type { StoryOutline } from '../hostile/outline.ts'
import { isPlainObject } from '../plain.ts'
import type { Args, ContextEntries, PlayContext, StoryContext } from '../types.ts'
import { asBound } from './bound.ts'
import { CALLBACK_PROP, eventName, withCallbackLoggers, type CallbackLog } from './callbacks.ts'
import { composeStory, type ComposedStory } from './compose.ts'
import { decorateStory, type Layer } from './decorate.ts'
import { StoryError, describeError, describeLoadError, isResizeNotice } from './errors.ts'
import { sourceOf } from './source.ts'
import { describeArg, revive, showArgs } from './values.ts'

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

/** What the frame uses of Vite's `import.meta.hot`. */
export interface Hot {
  on(event: 'vite:afterUpdate', listener: (payload: { updates: { type: string; path: string }[] }) => void): void
}

const ROOT_ID = 'melzin-root'
/** A stylesheet's module, as Vite tells it (and a Svelte component's styles, `?svelte&type=style&lang.css`). */
const STYLESHEET = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)/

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
/** The edits to the story's args, by name, as JSON: the <iframe>'s `data-args`, or `setEdits`'. */
let edits: Record<string, unknown> = {}
/** The args of the story rendered, once they're made. */
let live: LiveArgs | null = null
/** Whether the frame watches its <iframe>'s `data-args`. */
let watching = false
/** The story as it last rendered, and the modules it's composed from. */
let shownStory: { story: ComposedStory; stories: Module; preview: Module } | null = null
/** What changes the args the story sets, while the check looks for what its view can't hold (hostile.ts). */
let hostile: ((args: Args) => Args) | null = null

/** The args a story's view has, and what changes them. */
interface LiveArgs {
  /** What the story sets. */
  story: Args
  /** What the view gets: deep state, without the callback loggers. */
  args: Args
  /** Runs the decorators again with the args as they are, and shows what they make, once the story is mounted. */
  redecorate(): void
}

export async function renderFrame(options: FrameOptions): Promise<void> {
  window.addEventListener('pagehide', () => current?.abort(), { once: true })
  window.__melzin.sourceOf = (element) => sourceOf(element, options.runtime)
  window.__melzin.args = currentArgs
  window.__melzin.setEdits = setEdits
  window.__melzin.outline = (main) => outline(main, options.file)
  window.__melzin.renderWith = (changes) => renderWith(changes, options)
  watchEdits()
  // A module the story uses took its own update in this frame: it reloads. The frame module renders
  // the story again by running anew, and a stylesheet changes the page as it is.
  if (options.hot !== undefined) {
    const self = moduleOf(options.url ?? '')
    options.hot.on('vite:afterUpdate', ({ updates }) => {
      const updated = updates.filter((update) => update.type === 'js-update' && !STYLESHEET.test(update.path)).map((update) => moduleOf(update.path))
      if (!updated.includes(self) && updated.some(loaded)) location.reload()
    })
  }
  await render(options)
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
  if (frame.render > 1) record({ type: 'render' })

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
    showError(message)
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
    try {
      ;[stories, preview] = await Promise.all([options.stories(), options.preview?.() ?? Promise.resolve({})])
    } catch (error) {
      fail(new LoadError(describeLoadError(error)))
      return
    }
    if (signal.aborted) return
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
    shownStory = { story, stories, preview }
    const own = hostile?.(story.args) ?? story.args
    const args = (options.stateOf ?? ((plain: Args) => plain))({ ...own, ...revived(edits, own) })
    const context = storyContext(story, root, signal, args, options.leftOut, (prop, callArgs) => {
      const name = eventName(prop)
      if (!signal.aborted) record({ type: 'call', name, prop, args: callArgs, shown: showArgs(callArgs) })
      console.info(`[melzin] ${name}`, ...callArgs)
    })
    let shown: FrameExports | null = null
    live = {
      story: own,
      args,
      redecorate: () => {
        if (shown === null || signal.aborted) return
        try {
          shown.show(decorateStory(context, story.decorators))
        } catch (error) {
          fail(error)
        }
      },
    }
    const layer = decorateStory(context, story.decorators)
    const svelteContext = story.context === undefined ? undefined : contextMap(typeof story.context === 'function' ? story.context(context) : story.context)

    setStatus('rendering')
    shown = mounted = options.svelte.mount(options.Frame, {
      target: root,
      props: { layer, onerror: fail },
      ...(svelteContext === undefined ? {} : { context: svelteContext }),
    })
    await options.svelte.tick()
    // Laying the page out starts loading the fonts it uses, so `fonts.ready` waits for them.
    document.body.getBoundingClientRect()
    await document.fonts?.ready
    if (stopped()) return

    if (story.play !== undefined) {
      setStatus('playing')
      await story.play(await playContext(context, live, options.svelte.tick))
      if (stopped()) return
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

/** Whether the page has loaded a module (the probe keeps the list of everything it loaded). */
function loaded(module: string): boolean {
  return performance.getEntriesByType('resource').some((entry) => moduleOf(entry.name) === module)
}

function storyContext(story: ComposedStory, canvasElement: HTMLElement, abortSignal: AbortSignal, args: Args, leftOut: FrameOptions['leftOut'], log: CallbackLog): StoryContext {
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

async function playContext(context: StoryContext, args: LiveArgs, tick: () => Promise<void>): Promise<PlayContext> {
  const { within, userEvent } = await import('./testing.ts')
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
      for (const [name, value] of Object.entries(changes)) args.args[name] = value
      args.redecorate()
      return tick()
    },
    resetArgs: (names?: string[]) => {
      const all = new Set([...Object.keys(args.args), ...Object.keys(args.story), ...Object.keys(edits)])
      for (const name of names ?? all) setArg(args, name)
      args.redecorate()
      return tick()
    },
  } as PlayContext
  play.context = play
  return play
}

/**
 * Whether an edit can't set an arg, as it's a callback, which JSON can't hold: an `on…` prop that the story
 * sets to a function, or doesn't set. One it sets to anything else, like `onlyStep: true`, is as any other.
 */
function isCallback(name: string, story: Args): boolean {
  return CALLBACK_PROP.test(name) && (story[name] === undefined || typeof story[name] === 'function')
}

/** Each edit as the view gets it: with Dates where the story had them, and no callbacks. */
function revived(edits: Record<string, unknown>, story: Args): Args {
  const args: Args = {}
  for (const [name, edit] of Object.entries(edits)) if (!isCallback(name, story)) args[name] = revive(edit, story[name])
  return args
}

/** Puts an arg back as the frame started it: its edit, else what the story sets, else nothing. */
function setArg(args: LiveArgs, name: string): void {
  if (Object.hasOwn(edits, name) && !isCallback(name, args.story)) args.args[name] = revive(edits[name], args.story[name])
  else if (Object.hasOwn(args.story, name)) args.args[name] = args.story[name]
  else delete args.args[name]
}

/**
 * Sets the edits to the story's args: those that changed take their new value, and those no longer
 * edited go back to the story's. The others stay as they are, with what the view did to them.
 */
function setEdits(next: Record<string, unknown>): void {
  if (!isPlainObject(next)) throw new TypeError('setEdits takes an object of args, by name: setEdits({ question: "Lunch?" }).')
  const before = edits
  edits = { ...next }
  if (live === null) return
  let changed = false
  for (const name of new Set([...Object.keys(before), ...Object.keys(edits)])) {
    if (Object.hasOwn(before, name) && Object.hasOwn(edits, name) && sameJson(before[name], edits[name])) continue
    setArg(live, name)
    changed = true
  }
  if (changed) live.redecorate()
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
  const args = live
  if (args === null) return []
  return Object.keys(args.args).map((name) => describeArg(name, args.args[name], Object.hasOwn(edits, name) && !isCallback(name, args.story)))
}

/** The edits the frame's <iframe> sets with `data-args`, or undefined when it has none. */
function editsOfFrame(): Record<string, unknown> | undefined {
  const text = frameElement()?.getAttribute(ARGS_ATTRIBUTE)
  if (text === null || text === undefined) return undefined
  try {
    const parsed: unknown = JSON.parse(text)
    if (isPlainObject(parsed)) return parsed
  } catch {
    // Said below
  }
  console.warn(`[melzin] The frame's ${ARGS_ATTRIBUTE} isn't an object of args as JSON, so the story's args show as it sets them: ${text}`)
  return undefined
}

/** Edits the args as the frame's <iframe> changes its `data-args`, once. */
function watchEdits(): void {
  const element = frameElement()
  if (watching || element === null) return
  watching = true
  new MutationObserver(() => setEdits(editsOfFrame() ?? {})).observe(element, { attributes: true, attributeFilter: [ARGS_ATTRIBUTE] })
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
 * shows all of it.
 */
function showError(message: string): void {
  const host = document.createElement('melzin-error')
  host.setAttribute('role', 'alert')
  const shadow = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = `
    :host { all: initial; position: absolute; top: 0; left: 0; right: 0; min-height: 100vh; z-index: 2147483647; display: flow-root; background: #fff8eb; color: #1c1007; }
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
