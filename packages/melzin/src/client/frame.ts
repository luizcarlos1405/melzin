// Renders one story in its frame: `/__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned`. The
// server's frame module calls `renderFrame` with the story file and the preview file to load. The
// frame mounts the story's component with the merged args inside its decorators, runs `play`, and
// reports where it is on `window.__melzin` and `<html data-melzin-status>`.

import type { Component, mount as svelteMount, tick as svelteTick } from 'svelte'
import { STATUS_ATTRIBUTE, type FrameState, type FrameStatus } from '../frame-state.ts'
import type { ContextEntries, PlayContext, StoryContext } from '../types.ts'
import { eventName, withCallbackLoggers } from './callbacks.ts'
import { composeStory, type ComposedStory } from './compose.ts'
import { decorateStory, type Layer } from './decorate.ts'
import { StoryError, describeError, describeLoadError } from './errors.ts'

type Module = Record<string, unknown>

export interface FrameOptions {
  /** The project's own Svelte: the frame mounts with it, so there's one Svelte runtime. */
  svelte: { mount: typeof svelteMount; tick: typeof svelteTick }
  /** Melzin's root component (Frame.svelte), compiled by the project's Svelte. */
  Frame: Component<{ layer: Layer; onerror: (error: unknown) => void }>
  /** The story file, from the project's root. */
  file: string
  stories: () => Promise<Module>
  /** Loads the preview file, or null when the project has none. */
  preview: (() => Promise<Module>) | null
}

const ROOT_ID = 'melzin-root'

/** An error whose message is already the whole report. */
class LoadError extends StoryError {}

declare global {
  interface Window {
    __melzin: FrameState
  }
}

export async function renderFrame(options: FrameOptions): Promise<void> {
  const frame = window.__melzin
  const exportName = new URLSearchParams(location.search).get('story') ?? ''
  const abort = new AbortController()
  window.addEventListener('pagehide', () => abort.abort(), { once: true })

  const setStatus = (status: FrameStatus) => {
    if (frame.status === 'error') return
    frame.status = status
    document.documentElement.setAttribute(STATUS_ATTRIBUTE, status)
  }
  const fail = (error: unknown) => {
    const message = describeError(error)
    frame.errors.push(message)
    if (frame.status === 'error' || frame.status === 'ready') {
      console.error(`[melzin] ${message}`)
      return
    }
    frame.error = message
    setStatus('error')
    showError(message)
    console.error(`[melzin] ${message}`)
  }
  // Errors outside the boundary: in event handlers, timers, promises nobody awaited, and in modules
  // the story file loads. Before the story is ready they stop it; after, they're still recorded.
  window.addEventListener('error', (event: ErrorEvent) => fail(event.error ?? event.message))
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => fail(event.reason))
  // A function, so TypeScript doesn't take the status as fixed while `fail` can change it.
  const failed = () => frame.status === 'error'

  try {
    let stories: Module
    let preview: Module
    try {
      ;[stories, preview] = await Promise.all([options.stories(), options.preview?.() ?? Promise.resolve({})])
    } catch (error) {
      fail(new LoadError(describeLoadError(error)))
      return
    }
    const story = composeStory({ file: options.file, exportName, stories, preview })
    document.title = `${story.name} · ${story.title}`
    frame.story = { id: story.id, file: story.file, story: story.exportName, name: story.name, title: story.title }

    // The render starts from the story's own clock and a fresh seed, whatever the modules used.
    if (story.now !== undefined) frame.setClock(story.now)
    frame.reseed(frame.seed)

    const root = document.getElementById(ROOT_ID)
    if (root === null) throw new Error(`The frame has no #${ROOT_ID} to render into.`)
    const context = storyContext(story, root, abort.signal, (prop, args) => {
      const event = { name: eventName(prop), prop, args }
      frame.events.push(event)
      console.info(`[melzin] ${event.name}`, ...args)
    })
    const layer = decorateStory(context, story.decorators)
    const svelteContext = story.context === undefined ? undefined : contextMap(typeof story.context === 'function' ? story.context(context) : story.context)

    setStatus('rendering')
    options.svelte.mount(options.Frame, {
      target: root,
      props: { layer, onerror: fail },
      ...(svelteContext === undefined ? {} : { context: svelteContext }),
    })
    await options.svelte.tick()
    // Laying the page out starts loading the fonts it uses, so `fonts.ready` waits for them.
    root.getBoundingClientRect()
    await document.fonts?.ready
    if (failed()) return

    if (story.play !== undefined) {
      setStatus('playing')
      await story.play(await playContext(context))
      if (failed()) return
    }
    setStatus('ready')
  } catch (error) {
    fail(error)
  }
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
