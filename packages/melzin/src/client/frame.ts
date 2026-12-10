// Renders one story in its frame: `/__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned`. The
// server's frame module calls `renderFrame` with the story file and the preview file to load. The
// frame mounts the story's component with the merged args inside its decorators, runs `play`, and
// reports where it is on `window.__melzin` and `<html data-melzin-status>`. `window.__melzin` also
// says where an element is written (source.ts), for the canvas to name the element picked.
//
// A save renders the story again, in place, through Vite's hot reload: the frame module takes the
// update of every module the story uses, and runs anew with them (Melzin's Svelte doesn't swap
// components in place). Only the frames that use what changed render again, and a stylesheet changes
// in place. A module that takes its own updates, such as a component Svelte swaps with the app's own
// Vite config, reloads the frame instead: the story can't render again with it in place.

import type { Component, mount as svelteMount, tick as svelteTick, unmount as svelteUnmount } from 'svelte'
import { STATUS_ATTRIBUTE, type FrameState, type FrameStatus } from '../frame-state.ts'
import type { ContextEntries, PlayContext, StoryContext } from '../types.ts'
import { eventName, withCallbackLoggers } from './callbacks.ts'
import { composeStory, type ComposedStory } from './compose.ts'
import { decorateStory, type Layer } from './decorate.ts'
import { StoryError, describeError, describeLoadError } from './errors.ts'
import { sourceOf } from './source.ts'

type Module = Record<string, unknown>

export interface FrameOptions {
  /** The project's own Svelte: the frame mounts with it, so there's one Svelte runtime. */
  svelte: { mount: typeof svelteMount; unmount: typeof svelteUnmount; tick: typeof svelteTick }
  /** Melzin's root component (Frame.svelte), compiled by the project's Svelte. */
  Frame: Component<{ layer: Layer; onerror: (error: unknown) => void }>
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
let mounted: ReturnType<typeof svelteMount> | null = null
/** The instant the clock showed when the page started, for a story that stops saying its own. */
let startClock: number | undefined

export async function renderFrame(options: FrameOptions): Promise<void> {
  window.addEventListener('pagehide', () => current?.abort(), { once: true })
  window.__melzin.sourceOf = (element) => sourceOf(element, options.runtime)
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
  const exportName = new URLSearchParams(location.search).get('story') ?? ''
  const pageClock = (startClock ??= frame.now)
  const abort = new AbortController()
  current = abort
  const { signal } = abort
  // The story before goes, with what it said and heard
  if (mounted !== null) {
    const before = mounted
    mounted = null
    void Promise.resolve(options.svelte.unmount(before)).catch(() => {}) // it may have failed half-built
  }
  document.getElementById(ROOT_ID)?.replaceChildren()
  for (const shown of document.querySelectorAll('melzin-error')) shown.remove()
  frame.status = 'loading'
  frame.error = undefined
  frame.failedWhile = undefined
  frame.errors = []
  frame.events = []
  document.documentElement.setAttribute(STATUS_ATTRIBUTE, 'loading')

  const setStatus = (status: FrameStatus) => {
    if (signal.aborted || frame.status === 'error') return
    frame.status = status
    document.documentElement.setAttribute(STATUS_ATTRIBUTE, status)
  }
  const fail = (error: unknown) => {
    if (signal.aborted) return
    const message = describeError(error)
    frame.errors.push(message)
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
  window.addEventListener('error', (event: ErrorEvent) => fail(event.error ?? event.message), { signal })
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
    document.title = `${story.name} · ${story.title}`
    frame.story = { id: story.id, file: story.file, story: story.exportName, name: story.name, title: story.title }

    // The render starts from the story's own clock and a fresh seed, whatever the modules used.
    frame.setClock(story.now ?? pageClock)
    frame.reseed(frame.seed)

    const root = document.getElementById(ROOT_ID)
    if (root === null) throw new Error(`The frame has no #${ROOT_ID} to render into.`)
    const context = storyContext(story, root, signal, (prop, args) => {
      const event = { name: eventName(prop), prop, args }
      if (!signal.aborted) frame.events.push(event)
      console.info(`[melzin] ${event.name}`, ...args)
    })
    const layer = decorateStory(context, story.decorators)
    const svelteContext = story.context === undefined ? undefined : contextMap(typeof story.context === 'function' ? story.context(context) : story.context)

    setStatus('rendering')
    mounted = options.svelte.mount(options.Frame, {
      target: root,
      props: { layer, onerror: fail },
      ...(svelteContext === undefined ? {} : { context: svelteContext }),
    })
    await options.svelte.tick()
    // Laying the page out starts loading the fonts it uses, so `fonts.ready` waits for them.
    root.getBoundingClientRect()
    await document.fonts?.ready
    if (stopped()) return

    if (story.play !== undefined) {
      setStatus('playing')
      await story.play(await playContext(context))
      if (stopped()) return
    }
    setStatus('ready')
  } catch (error) {
    fail(error)
  }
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

function storyContext(story: ComposedStory, canvasElement: HTMLElement, abortSignal: AbortSignal, log: (prop: string, args: unknown[]) => void): StoryContext {
  return {
    id: story.id,
    name: story.name,
    title: story.title,
    args: withCallbackLoggers(story.args, log),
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

async function playContext(context: StoryContext): Promise<PlayContext> {
  const { within, userEvent } = await import('./testing.ts')
  const play = {
    ...context,
    canvas: within(context.canvasElement),
    userEvent: userEvent.setup(),
    step: async (label: string, run: (context: PlayContext) => unknown) => {
      console.info(`[melzin] step: ${label}`)
      await run(play)
    },
  } as PlayContext
  play.context = play
  return play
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
