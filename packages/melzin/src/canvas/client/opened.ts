// The page a design opens on by itself, in the browser: the imperative shell around the core
// (core/opened.ts), and the page's view (ui/Opened.svelte, which chrome.svelte.ts mounts). The view
// leaves a screen for the design's page, at its size: this loads the page there, and listens to it as
// it loads, as the canvas does (frames.ts): what happens in its frame, and its story's args, read
// once it has built itself, and again after an edit, a click, a key or a field changed in it. The
// edits are the tab's: kept in its session for the canvas to have them back, and dropped as the tab
// reloads.
//
// The server says when files are saved and when the board changes: a page that doesn't take a change
// itself loads again when it used a file saved, and a design renamed, resized or removed shows so. P
// shows or hides the panel and R loads the page again; once the page has the focus, every key is its
// own. Leaving for the canvas, by its button or the browser's Back, tells the canvas to stay on the
// view it had (canvas.ts).

import { openedState, openedUpdate, openedView, type OpenedEvent, type OpenedState } from '../core/opened.ts'
import { editsKept, editsWritten, keptEdits, panelShownAtStart, type StoryArg, type StoryEdits } from '../core/panel.ts'
import { mountOpened, writeNow } from './chrome.svelte.ts'
import { argsOfFrame, askingOffers, listenToFrame, writeEdits } from './frames.ts'
import { listenKeys } from './keys.ts'
import { isBuilding, isGone, pageUses, STATUS } from './open.ts'
import { fetchBoard, listen } from './server.ts'
import { forgetStore, hashName, readStore, reloaded, writeStore } from './store.ts'

/** What's done in a page that may change its story's args, as a view does with a bound prop. */
const USES = ['pointerup', 'keyup', 'input', 'change']

async function start(): Promise<void> {
  const chrome = mountOpened(document.body)
  let board
  try {
    board = await fetchBoard()
  } catch (error) {
    chrome.notice = `The designs couldn't load: ${error instanceof Error ? error.message : String(error)}. Is Melzin still running?`
    return
  }
  const panelKey = `melzin:${board.title}:opened-panel`
  const editsKey = `melzin:${board.title}:edits`
  const backKey = `melzin:${board.title}:back`
  const session = () => sessionStorage

  // The tab's edits, unless it reloaded the page, which drops them
  if (reloaded()) forgetStore(editsKey, session)
  let state: OpenedState = openedState(board, hashName(), keptEdits(readStore(editsKey, session)))
  /** The design's page, in the screen the view leaves for it; null with no design. */
  let frame: HTMLIFrameElement | null = null
  /** The last one whose page has loaded: until then, a frame has an empty page, which says nothing of the design. */
  let loadedFrame: HTMLIFrameElement | null = null

  /** Says a time (ms since 1970) as the panel's log shows it: 14:03:09. */
  const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  const timeText = (time: number) => clock.format(time)

  function dispatch(event: OpenedEvent): void {
    const before = state
    state = openedUpdate(state, event)
    if (state !== before) render(before, state)
  }

  /** Writes what changed; `before` null: everything, as the page opens. */
  function render(before: OpenedState | null, after: OpenedState): void {
    const view = openedView(after, timeText)
    if (after.board !== before?.board || after.design !== before.design) {
      chrome.design = view.design
      chrome.canvas = view.canvas
      chrome.page = view.page
      chrome.notice = view.notice
      document.title = view.title
    }
    if (after.design !== before?.design || after.log !== before.log || after.args !== before.args || after.offers !== before.offers || after.edits !== before.edits) chrome.panel = view.panel
    if (after.edits !== before?.edits) {
      writeStore(editsKey, editsKept(after.edits), session)
      // Written again whatever they say, as on the canvas (stage.ts): its view can have changed an arg that's set to the same
      if (frame !== null) writeEdits(frame, editsWritten(editsOf(after)), editsOf(after) !== (before === null ? undefined : editsOf(before)))
      // Its frame renders its story with them: the panel reads them then
      argsSoon()
    }
    // Its page loads where the view has left room for it: the design shown, another one, or the same at another address
    const shown = after.design
    const was = before === null ? null : before.design
    if (shown === null) frame = null
    else if (was === null || shown.id !== was.id || shown.url !== was.url) {
      writeNow()
      load()
    }
  }

  /** The edits to the design's story, if any. */
  function editsOf({ edits, design }: OpenedState): StoryEdits | undefined {
    return edits.get(design?.ref ?? '')
  }

  /** Loads the design's page in the screen the view leaves for it, in its system mode if it has one, with its story's edits. */
  function load(): void {
    const design = state.design
    const screen = document.getElementById('screen')
    if (design === null || screen === null) return
    const iframe = document.createElement('iframe')
    iframe.title = design.name
    if (design.scheme !== undefined) iframe.style.colorScheme = design.scheme
    // Before its page loads, which takes the edits as it renders
    writeEdits(iframe, editsWritten(editsOf(state)))
    iframe.addEventListener('load', () => {
      if (frame === iframe) loaded(iframe)
    })
    iframe.src = design.url
    screen.replaceChildren(iframe)
    frame = iframe
  }

  /** Listens to a page that has just loaded: what happens in its frame, and what's done in it, which may change its args. */
  function loaded(iframe: HTMLIFrameElement): void {
    loadedFrame = iframe
    listenToFrame(iframe, (events, fresh) => {
      dispatch({ type: 'frame-events', events, fresh, time: Date.now() })
      // A callback called may have changed the args, as the view sets a bound prop and says so
      if (!fresh) argsSoon()
    })
    let doc: Document | null = null
    try {
      doc = iframe.contentDocument
    } catch {
      // another site's page
    }
    const win = doc?.defaultView ?? null
    if (doc !== null && win !== null) {
      for (const type of USES) win.addEventListener(type, () => argsSoon(), { capture: true })
      // A story's page says when it has built itself: its args are read then
      new MutationObserver(() => argsSoon()).observe(doc.documentElement, { attributes: true, attributeFilter: [STATUS] })
    }
    readArgs()
  }

  /** The story's args as its frame says them now; undefined until its page has loaded and built itself. */
  function argsNow(): StoryArg[] | null | undefined {
    if (frame === null || frame !== loadedFrame) return undefined
    let doc: Document | null = null
    try {
      doc = frame.contentDocument // null for another site's page, which says none
    } catch {
      // another site's page
    }
    return doc !== null && isBuilding(doc) ? undefined : argsOfFrame(frame)
  }

  /** Reads the story's args from its frame, once its page has loaded and built itself, and what else it offers the panel. */
  function readArgs(again = false): void {
    const args = argsNow()
    if (frame === null || args === undefined) return // read once it's done
    dispatch({ type: 'args', args })
    askOffers(frame, (offers) => dispatch({ type: 'offers', offers }), again)
  }

  /** Asks the design's frame what its view takes and what to try it with, once for each time its story renders, or again. */
  const askOffers = askingOffers()

  let argsFrame = 0
  /** Reads the args on the next frame, once what may have changed them is shown: an edit, a click in the page. */
  function argsSoon(): void {
    if (argsFrame !== 0) return
    argsFrame = requestAnimationFrame(() => {
      argsFrame = 0
      readArgs()
    })
  }

  /**
   * Loads the design's page again, with its edits. A frame stops the page's own scripts from taking it
   * elsewhere, so it's still on the design's address, unless it's a page of another site, or a page that
   * isn't a frame: it loads afresh then.
   */
  function reload(): void {
    const design = state.design
    if (frame === null || design === null) return
    try {
      const win = frame.contentWindow!
      if (win.location.href === new URL(design.url, location.href).href) {
        win.location.reload()
        return
      }
    } catch {
      // another site's page
    }
    load()
  }

  /** Shows or hides the panel, as the page opens next time too. */
  function showPanel(shown: boolean): void {
    chrome.panelShown = shown
    writeStore(panelKey, shown)
  }

  /** Fetches the board again, and shows the design as it is on it now. */
  async function refreshBoard(): Promise<void> {
    try {
      dispatch({ type: 'board', board: await fetchBoard() })
    } catch {
      // the server is gone: fetched again once it's back
    }
  }

  /**
   * Files were saved (their addresses; null: any, as the server was gone): the page loads again if it used one and
   * doesn't take a change itself, or if it only says that its design had gone, as it's back. And it says what its view
   * takes again, as no page uses a file of types.
   */
  function saved(files: readonly string[] | null): void {
    if (frame === null || state.design === null) return
    const isUsed = !state.design.updatesItself && (files === null || pageUses(frame, new Set(files)))
    if (isUsed || isGone(frame)) reload()
    readArgs(true)
  }

  chrome.panelShown = panelShownAtStart(readStore(panelKey), innerWidth)
  render(null, state)

  chrome.onReload = () => reload()
  chrome.onTogglePanel = () => showPanel(!chrome.panelShown)
  chrome.onClosePanel = () => showPanel(false)
  chrome.onEditArg = ({ name, value }) => {
    const args = argsNow()
    dispatch({ type: 'edit', name, value, ...(args === undefined ? {} : { args }) })
  }
  chrome.onLeaveOut = ({ name }) => dispatch({ type: 'leave-out', name })
  chrome.onResetArg = ({ name }) => dispatch({ type: 'reset-args', names: [name] })
  chrome.onResetArgs = () => dispatch({ type: 'reset-args', names: null })
  chrome.onTry = ({ label }) => dispatch({ type: 'try', label })
  chrome.onClearEvents = () => dispatch({ type: 'clear-events' })
  listenKeys((command) => {
    switch (command) {
      case 'panel':
        showPanel(!chrome.panelShown)
        return true
      case 'reload':
        reload()
        return true
      default:
        return false
    }
  })
  addEventListener('hashchange', () => dispatch({ type: 'name', name: hashName() }))
  // The canvas this goes back to stays on the view it had, rather than fitting the design
  addEventListener('pagehide', () => writeStore(backKey, true, session))
  listen({
    connected(again) {
      // Files may have changed while the server was gone
      if (!again) return
      void refreshBoard()
      saved(null)
    },
    board() {
      void refreshBoard()
    },
    files(files) {
      saved(files)
    },
    picture() {},
    pictures() {},
  })
}

void start()
