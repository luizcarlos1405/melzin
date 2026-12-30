// Errors a frame reports. A StoryError is a mistake in the story files that Melzin can explain, so
// its message is the whole report. Anything else came from the project's code, and keeps its stack.

/** A mistake in a story file or the preview file, explained in its message. */
export class StoryError extends Error {
  override name = 'StoryError'
}

/** The text a frame shows and records for an error. */
export function describeError(error: unknown): string {
  if (error instanceof StoryError) return error.message
  if (error instanceof Error) {
    const heading = `${error.name}: ${error.message}`
    const stack = typeof error.stack === 'string' ? error.stack : ''
    // V8 starts the stack with the heading; Firefox and WebKit don't.
    const frames = stack.startsWith(heading) ? stack.slice(heading.length) : stack ? `\n${stack}` : ''
    return (heading + frames).trimEnd()
  }
  try {
    return `Thrown: ${typeof error === 'string' ? error : JSON.stringify(error)}`
  } catch {
    return `Thrown: ${String(error)}`
  }
}

/**
 * Whether an error event is only the browser's notice that a ResizeObserver has more to tell, in the next frame, as
 * its callback changed a box's size. Nothing threw: it's how a view fits itself to its box, like a menu that moves
 * what doesn't fit under More.
 */
export function isResizeNotice({ error, message }: Pick<ErrorEvent, 'error' | 'message'>): boolean {
  return error == null && message.startsWith('ResizeObserver loop')
}

/** How each browser says a module couldn't load: Chrome and Edge, Firefox, then Safari. */
const IMPORT_FAILED = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/

/**
 * The text a frame shows when loading the story file failed. The browser only says that a module
 * didn't load; Vite knows why, and says it over the frame and in the terminal.
 */
export function describeLoadError(error: unknown): string {
  const message = describeError(error)
  if (!(error instanceof TypeError && IMPORT_FAILED.test(error.message))) return message
  return `${message}\n\nThe browser couldn't load the story file, or a module it imports. Vite says why over this frame, and in the terminal where melzin runs: often a typo, a missing file or a component that doesn't compile.`
}
