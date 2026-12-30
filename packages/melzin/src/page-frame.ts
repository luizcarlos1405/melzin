// What a plain HTML page runs in its frame, after the probe, the frozen clock (determinism.ts) and the
// event log (frame-log.ts), before any of its own scripts: its theme on <html>, and the frame's status
// on `window.__melzin` and `<html data-melzin-status>`, as a story's frame says them (client/frame.ts).
// The page is ready once it has loaded, with its fonts. An error before that stops it, and one after
// is recorded. The page shows either way: the error is for whatever drives the frame. The server
// inlines this function's source into the page (page-views.ts), so it must not use anything from
// outside its own body.

import type { FrameState } from './frame-state.ts'

export interface PageFrameOptions {
  /** The attribute on <html> that holds the theme, or `class`. */
  attribute: string
  /** The theme the frame shows the page in, if any. */
  theme?: string
  story: NonNullable<FrameState['story']>
}

export function startPageFrame(global: any, options: PageFrameOptions): void {
  const frame: FrameState = global.__melzin
  const html: HTMLElement = global.document.documentElement
  if (options.theme !== undefined) {
    if (options.attribute === 'class') html.classList.add(options.theme)
    else html.setAttribute(options.attribute, options.theme)
  }
  frame.story = options.story
  frame.render = 1
  const setStatus = (status: FrameState['status']) => {
    frame.status = status
    html.setAttribute('data-melzin-status', status)
  }
  setStatus('loading')

  // As client/errors.ts' describeError says an error: its name, its message and its stack
  const describe = (error: unknown): string => {
    if (error instanceof global.Error) {
      const { name, message, stack } = error as Error
      const heading = `${name}: ${message}`
      const frames = typeof stack !== 'string' || stack === '' ? '' : stack.startsWith(heading) ? stack.slice(heading.length) : `\n${stack}`
      return (heading + frames).trimEnd()
    }
    try {
      return `Thrown: ${typeof error === 'string' ? error : JSON.stringify(error)}`
    } catch {
      return `Thrown: ${String(error)}`
    }
  }
  const fail = (error: unknown) => {
    const message = describe(error)
    frame.errors.push(message)
    frame.record?.({ type: 'error', message })
    global.console.error(`[melzin] ${message}`)
    if (frame.status === 'ready' || frame.status === 'error') return
    frame.error = message
    frame.failedWhile = 'rendering'
    setStatus('error')
  }
  // A script's errors, not a file's that didn't load: those don't reach the window, and the browser
  // says them to whatever drives the frame
  global.addEventListener('error', (event: ErrorEvent) => {
    // Nor the browser's notice that a ResizeObserver has more to tell in the next frame (client/errors.ts), which nothing threw
    if (event.error == null && event.message.startsWith('ResizeObserver loop')) return
    fail(event.error ?? event.message)
  })
  global.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => fail(event.reason))
  global.addEventListener(
    'load',
    () => {
      // Laying the page out starts loading the fonts it uses, so `fonts.ready` waits for them
      global.document.body?.getBoundingClientRect()
      void Promise.resolve(global.document.fonts?.ready).then(() => {
        if (frame.status === 'loading') setStatus('ready')
      })
    },
    { once: true },
  )
}
