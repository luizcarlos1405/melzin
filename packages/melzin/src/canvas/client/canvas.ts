// The canvas in the browser: the imperative shell around the core (../core). Every event goes through
// the core's `update`, which returns the next state; the stage then writes what changed, and the core
// is told the time again when it asks (`nextTick`): on the next frame while it glides, at a moment
// to settle once it has stopped, when a page has been drawn long enough to show or to be pictured.
//
// Pictures: the canvas asks the server which it keeps, shows each once its image has decoded, and
// asks for the ones missing or out of date, which a browser out of sight makes, nearest the middle of
// the screen first; the server tells of each one made. With no such browser, the canvas makes them
// itself, of the pages the core says, and sends them to the server to keep.
//
// Saves: the server says when files are saved and when the board changes. The canvas then shows the
// board as it is, loads again the pages that used a file saved (a story's frame takes the change
// itself, through Vite's hot reload), and asks for the pictures that are out of date.
//
// The list beside the canvas (ui/DesignList.svelte) shows its designs by section, and finds them with
// its search, under which the size and theme filters are. The filters are kept for the tab, so a reload
// shows what they showed; the sections hidden and folded, and whether the list shows, are kept for good.
//
// The address follows the design selected and the filters (see core/links.ts), so it links to what
// the canvas shows: opened, it shows that, and a hash changed by hand goes to the design it names.
//
// The canvas's page is a Svelte view (ui/Canvas.svelte, which chrome.svelte.ts mounts), with the list
// and the toolbar in it: the shell sets what it shows from the core's state, and turns its buttons into
// the core's events. The stage stays plain DOM, in the places the page gives it. Keys (keys.ts) do what
// the toolbar's buttons do, and more: ? lists them.
//
// A design is copied or saved as an image (image.ts) from the buttons over it, or with C and S: the
// core loads its page first, and says once it's ready to draw (state.exporting). Their Open link, and
// Enter, open it on its own, beside its panel, in this tab (opened.ts): coming back, the canvas stays
// on the view it had. Ctrl + C copies a reference to the element picked, or the design selected, as
// text for an AI agent (core/pick.ts).
//
// A click inside the design selected picks the element under the pointer (core/pick.ts): the core
// says where (state.picking), and the canvas reads the page there, as it finds the element again by
// its selector once the page has loaded or built itself again. A story's frame also says where the
// element is written. The canvas tells the server what it shows, for `melzin state`: when that
// changes, when the tab gets the focus, and when it connects.
//
// The panel at its right (ui/DesignPanel.svelte, P) shows the design selected: its story's args, which
// an edit changes in every frame of the story, and what happened in its frame, which the canvas hears
// from each page as it loads (frames.ts, core/panel.ts). The edits are the tab's: kept in its session,
// for the page a design opens on to have them, and dropped as the tab reloads. U uses the design: its
// page takes clicks and keys, until Escape or a click outside it (use.ts).

import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from '../core/camera.ts'
import { keptFilters } from '../core/filters.ts'
import { hashOf, linkFilters, linkOf } from '../core/links.ts'
import { listOf, listShownAtStart } from '../core/list.ts'
import { editsKept, keptEdits, panelShownAtStart, type StoryArg } from '../core/panel.ts'
import { escapeOf, referenceOf, sourceSaid, stateReport, type PageElement, type Picking, type Source } from '../core/pick.ts'
import { designKey, pictureAsk, pictureParams, sameAsk, TAKES_MS, type KeptPicture, type PictureAsk } from '../core/pictures.ts'
import {
  actionsFor,
  followsPage,
  framesOf,
  initialState,
  nextTick,
  overlay,
  panelOf,
  picturesToMake,
  update,
  wantedPictures,
  type CanvasEvent,
  type CanvasState,
  type Picturing,
} from '../core/state.ts'
import { picturesNote, typedZoom } from '../core/toolbar.ts'
import type { Board, Design, View } from '../core/types.ts'
import { DESIGN_PATH } from '../paths.ts'
import { mountCanvas, writeNow } from './chrome.svelte.ts'
import { copyText } from './clipboard.ts'
import { generatedPattern, selectorOf, textOf } from './elements.ts'
import { argsOfFrame, askingOffers, listenToFrame } from './frames.ts'
import { copiesImages, copyPng, download, imageName, pngOf, saveFolder, savesInFolders, writePng, type Png } from './image.ts'
import { wire } from './input.ts'
import { keepKeyboard, listenKeys } from './keys.ts'
import { base64, filesOf, isBuilding, isGone, pageUses } from './open.ts'
import { drawDesign, forgetFiles } from './picture.ts'
import { fetchBoard, keepPicture, listen, listPictures, reportState, wantPictures } from './server.ts'
import { Stage } from './stage.ts'
import { forgetStore, hashName, readStore, reloaded, writeStore } from './store.ts'
import { followUse } from './use.ts'

/** The view is saved once it has stopped changing this long. */
const SAVE_MS = 300
/** What the canvas shows is told to the server once it has stopped changing this long. */
const STATE_MS = 250

/**
 * This tab's name for the server, which keeps what each canvas shows. randomUUID is only there on
 * https or localhost: on the network (--host), the tab makes up a name of its own.
 */
const TAB = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

const byId = (id: string): HTMLElement => {
  const element = document.getElementById(id)
  if (element === null) throw new Error(`The canvas's page has no #${id}`)
  return element
}

async function start(): Promise<void> {
  // The page shows before the designs come, and its buttons work once they have
  const chrome = mountCanvas(document.body)
  const viewport = byId('viewport')
  const search = byId('search') as HTMLInputElement
  let board: Board
  try {
    board = await fetchBoard()
  } catch (error) {
    chrome.notice = `The designs couldn't load: ${error instanceof Error ? error.message : String(error)}. Is Melzin still running?`
    return
  }
  document.title = board.title === '' ? 'Melzin' : `${board.title} · Melzin`

  // The pictures shown are of pages in the system's mode, sharp at the screen's density, and laid out
  // with this browser's scrollbars
  const dark = matchMedia('(prefers-color-scheme: dark)')
  const currentAsk = () => pictureAsk(dark.matches, devicePixelRatio, scrollbarWidth())
  const storeKey = `melzin:${board.title}:view`
  const filtersKey = `melzin:${board.title}:filters`
  const hiddenKey = `melzin:${board.title}:hidden`
  const foldedKey = `melzin:${board.title}:folded`
  const listKey = `melzin:${board.title}:list`
  const panelKey = `melzin:${board.title}:panel`
  const editsKey = `melzin:${board.title}:edits`
  const backKey = `melzin:${board.title}:back`
  const session = () => sessionStorage
  const names = (value: unknown) => (Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : [])

  // The list shows as it did last time, else unless the screen is narrow; the panel as it did, else on a wide one
  chrome.listShown = listShownAtStart(readStore(listKey), innerWidth)
  chrome.panelShown = panelShownAtStart(readStore(panelKey), innerWidth)
  writeNow() // before the canvas is measured

  // A link's filters, else the tab's
  const query = new URLSearchParams(location.search)
  const linked = linkFilters(board, { sizes: query.get('sizes'), themes: query.get('themes') })
  if (linked !== null) writeStore(filtersKey, linked, session)
  // The tab's edits, unless it reloaded the canvas, which drops them
  if (reloaded()) forgetStore(editsKey, session)

  let state: CanvasState = initialState(
    { width: viewport.clientWidth, height: viewport.clientHeight },
    {
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      ask: currentAsk(),
      filters: linked ?? keptFilters(readStore(filtersKey, session)),
      hidden: names(readStore(hiddenKey)),
      folded: names(readStore(foldedKey)),
      hoverless: matchMedia('(hover: none)').matches,
      edits: keptEdits(readStore(editsKey, session)),
    },
  )
  const stage = new Stage(
    {
      viewport,
      world: byId('world'),
      labels: byId('labels'),
      hover: byId('hover'),
      selection: byId('selection'),
      size: byId('size'),
      picked: byId('picked'),
      pickedName: byId('picked-name'),
      actions: byId('actions'),
    },
    {
      measured: (id, measure) => dispatch({ type: 'measured', id, ...measure, now: performance.now() }),
      // Built, a page's element picked is found again, and the selected one's args read
      loaded: (id, building) => {
        dispatch({ type: 'page-loaded', id, building, now: performance.now() })
        hearFrom(id)
        if (building) return
        findPicked(id)
        if (id === state.selected) readArgs(id)
      },
      changed: (id, building) => {
        dispatch({ type: 'page-changed', id, building, now: performance.now() })
        if (building) return
        findPicked(id)
        if (id === state.selected) argsSoon()
      },
      // A page's changes matter to a picture the canvas is to make of it: whether it has built itself
      following: (id) => followsPage(state, id),
    },
  )
  /** Shows or hides the list; what's on the canvas stays where it is on the screen. */
  function showList(shown: boolean): void {
    const before = viewport.getBoundingClientRect().left
    chrome.listShown = shown
    writeNow()
    writeStore(listKey, shown)
    dispatch({ type: 'pan', dx: before - viewport.getBoundingClientRect().left, dy: 0, now: performance.now() })
  }

  let toastTimer: ReturnType<typeof setTimeout> | undefined

  /** Says what was just done, for a moment. */
  function toast(text: string): void {
    chrome.toast = { text, shown: true }
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => (chrome.toast = { text, shown: false }), 1800)
  }

  function showHelp(shown: boolean): void {
    chrome.help = shown
  }

  /** Shows or hides the panel; what's on the canvas stays where it is on the screen, as the canvas grows or shrinks at its right. */
  function showPanel(shown: boolean): void {
    chrome.panelShown = shown
    writeStore(panelKey, shown)
  }

  // ---------------------------------------------------------------- the panel, and the design in use

  /** Says a time (ms since 1970) as the panel's log shows it: 14:03:09. */
  const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  const timeText = (time: number) => clock.format(time)

  const use = followUse(viewport, {
    wheel: (event) => dispatch(event),
    escape: () => dispatch({ type: 'use', id: null, now: performance.now() }),
    // What's done in the page may change its args, as a view does with a bound prop
    used: () => argsSoon(),
  })

  /** Uses a design, or stops using it when it's the one in use. */
  function toggleUse(id: string | null): void {
    if (id === null || !state.layout.designs.has(id)) {
      toast('Select a design first')
      return
    }
    dispatch({ type: 'use', id: state.using === id ? null : id, now: performance.now() })
  }

  /** Listens to a design's page as it loads: what happens in its frame. */
  function hearFrom(id: string): void {
    const iframe = stage.page(id)
    if (iframe === null) return
    listenToFrame(iframe, (events, fresh) => {
      dispatch({ type: 'frame-events', id, events, fresh, time: Date.now(), now: performance.now() })
      // A callback called may have changed the args, as the view sets a bound prop and says so
      if (!fresh && id === state.selected) argsSoon()
    })
  }

  /** A design's args as its frame says them now; undefined until its page has loaded and built itself. */
  function argsNow(id: string | null): StoryArg[] | null | undefined {
    const iframe = id === null ? null : stage.page(id)
    if (id === null || iframe === null || !state.pages.get(id)?.loaded) return undefined
    const doc = iframe.contentDocument // null for another site's page, which says none
    return doc !== null && isBuilding(doc) ? undefined : argsOfFrame(iframe)
  }

  /** Reads a design's args from its frame, once its page has loaded and built itself, and what else it offers the panel. */
  function readArgs(id: string | null, again = false): void {
    const args = argsNow(id)
    const iframe = id === null ? null : stage.page(id)
    if (id === null || iframe === null || args === undefined) return // read once it's done
    dispatch({ type: 'args', id, args, now: performance.now() })
    askOffers(iframe, (offers) => dispatch({ type: 'offers', id, offers, now: performance.now() }), again)
  }

  /** Asks a frame what its view takes and what to try it with, once for each time its story renders, or again. */
  const askOffers = askingOffers()

  let argsFrame = 0
  /** Reads the args of the design selected on the next frame, once what may have changed them is shown: an edit, a click in its page. */
  function argsSoon(): void {
    if (argsFrame !== 0) return
    argsFrame = requestAnimationFrame(() => {
      argsFrame = 0
      readArgs(state.selected)
    })
  }

  /** The story of the design selected, by its ref, whose args the panel edits. */
  function selectedRef(): string | null {
    return (state.selected === null ? undefined : state.designs.get(state.selected))?.ref ?? null
  }

  /** Fetches the board again and loads every page again, as after a save of every file. */
  async function reloadAll(): Promise<void> {
    if (!(await refreshBoard())) {
      toast("The designs couldn't load: is Melzin still running?")
      return
    }
    forgetFiles()
    const ids = [...state.pages.keys()].filter((id) => stage.page(id) !== null)
    if (ids.length > 0) {
      dispatch({ type: 'reload', ids, now: performance.now() })
      for (const id of ids) stage.reload(id)
    }
    void askPictures()
    toast('Designs reloaded')
  }

  // ---------------------------------------------------------------- a design as an image

  const folderKey = `melzin:${board.title}:save-folder`
  /** The image being made: one at a time. */
  let imaging = false
  /** The image waiting for its design's page, until the core says it's ready. */
  let job: { id: string; resolve(png: Png): void; reject(error: unknown): void } | null = null
  const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

  /** The design to make an image of, unless one is being made. */
  function imaged(id: string | null): Design | null {
    const design = id === null ? undefined : state.designs.get(id)
    if (design === undefined) toast('Select a design first')
    if (design === undefined || imaging) return null
    imaging = true
    return design
  }

  /** A design as a PNG, once the core has its page ready. */
  function imageOf(id: string): Promise<Png> {
    return new Promise((resolve, reject) => {
      job = { id, resolve, reject }
      dispatch({ type: 'export', id, now: performance.now() })
      if (state.exporting?.id === id) return
      // It left the canvas, while a folder was chosen say
      job = null
      reject(new Error("it's no longer on the canvas"))
    })
  }

  async function drawImage(made: NonNullable<typeof job>): Promise<void> {
    try {
      const iframe = stage.page(made.id)
      const rect = state.layout.designs.get(made.id)
      if (iframe === null || rect === undefined) throw new Error('its page is gone')
      made.resolve(await pngOf(iframe, rect.width, rect.height))
    } catch (error) {
      made.reject(error)
    } finally {
      dispatch({ type: 'export', id: null, now: performance.now() })
    }
  }

  function copyImage(id: string | null): void {
    if (!copiesImages()) {
      toast("This browser can't copy images: save it instead (S)")
      return
    }
    const design = imaged(id)
    if (design === null) return
    toast(`Copying ${design.name}…`)
    const png = imageOf(design.id)
    png.catch(() => {}) // said below
    void (async () => {
      try {
        const { width, height } = await copyPng(png)
        toast(`Copied ${design.name} (${width} × ${height})`)
      } catch (error) {
        // Why the image couldn't be made, else why the clipboard didn't take it
        toast(`Couldn't copy ${design.name}: ${reason(await png.then(() => error, (drawing: unknown) => drawing))}`)
      } finally {
        imaging = false
      }
    })()
  }

  /** Copies a reference to the element picked, else the design selected; with neither, it's not the canvas's to copy. */
  function copyReference(): boolean {
    const reference = referenceOf(state)
    if (reference === null) return false
    void copyText(reference).then(
      () => toast(`Copied ${reference}`),
      (error: unknown) => toast(`Couldn't copy the reference: ${reason(error)}`),
    )
    return true
  }

  function saveImage(id: string | null, choose: boolean): void {
    const design = imaged(id)
    if (design === null) return
    const name = imageName(design.id)
    void (async () => {
      try {
        if (!savesInFolders()) {
          download((await imageOf(design.id)).blob, name)
          toast(`Downloaded ${name}`)
          return
        }
        // The folder first, while the key or the click still allows asking for it
        const folder = await saveFolder(folderKey, choose)
        toast(`Saving ${design.name}…`)
        const file = await writePng(folder, name, await imageOf(design.id))
        toast(`Saved ${file} in ${folder.name || 'the folder'}`)
      } catch (error) {
        const named = error instanceof DOMException ? error.name : ''
        if (named === 'NotFoundError') toast(`Couldn't save ${design.name}: its folder is gone (Shift + S chooses another)`)
        else if (named !== 'AbortError') toast(`Couldn't save ${design.name}: ${reason(error)}`) // not a picker cancelled
      } finally {
        imaging = false
      }
    })()
  }

  keepKeyboard()
  listenKeys((command) => {
    const now = performance.now()
    switch (command) {
      case 'fit-all':
        dispatch({ type: 'fit', target: 'all', now })
        return true
      case 'fit-selected':
        if (state.selected !== null) dispatch({ type: 'fit', target: state.selected, now })
        return true
      case 'actual-size':
        dispatch({ type: 'actual-size', now })
        return true
      case 'zoom-in':
        dispatch({ type: 'zoom', factor: ZOOM_STEP, now })
        return true
      case 'zoom-out':
        dispatch({ type: 'zoom', factor: 1 / ZOOM_STEP, now })
        return true
      case 'previous':
      case 'next':
      case 'up':
      case 'down':
        dispatch({ type: 'step', direction: command, now })
        return true
      case 'open': {
        if (state.selected === null || !state.designs.has(state.selected)) return false
        // The view as it is, for the canvas to come back to: it's kept once the canvas is still, otherwise
        clearTimeout(saveTimer)
        writeStore(storeKey, state.view)
        location.assign(openedAt(state.selected))
        return true
      }
      case 'copy':
        copyImage(state.selected ?? state.hover)
        return true
      case 'copy-reference':
        return copyReference()
      case 'save':
      case 'save-elsewhere':
        saveImage(state.selected ?? state.hover, command === 'save-elsewhere')
        return true
      case 'reload':
        void reloadAll()
        return true
      case 'search':
        if (!chrome.listShown) showList(true)
        search.focus()
        search.select()
        return true
      case 'list':
        showList(!chrome.listShown)
        return true
      case 'help':
        showHelp(!chrome.help)
        return true
      case 'use':
        toggleUse(state.selected)
        return true
      case 'panel':
        showPanel(!chrome.panelShown)
        return true
      case 'escape':
        // One thing at a time, and not while a menu is open: Escape closes it
        if (document.querySelector('.menu:popover-open') !== null) return false
        switch (escapeOf(state, { help: chrome.help })) {
          case 'help':
            showHelp(false)
            return true
          case 'stop-using':
            dispatch({ type: 'use', id: null, now })
            return true
          case 'unpick':
            dispatch({ type: 'unpick', now })
            return true
          case 'deselect':
            dispatch({ type: 'select', id: null, fit: false, now })
            return true
          case 'search':
            dispatch({ type: 'search', text: '', now })
            return true
          case null:
            return false
        }
    }
  })

  let frame = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  const tick = () => dispatch({ type: 'tick', now: performance.now() })

  function dispatch(event: CanvasEvent): void {
    const before = state
    state = update(state, event)
    if (state !== before) render(before, state)
    schedule()
  }

  function render(before: CanvasState, after: CanvasState): void {
    if (after.board !== before.board) stage.sync(after.board)
    if (after.layout !== before.layout || after.board !== before.board) stage.place(after.layout)
    if (after.pages !== before.pages || after.board !== before.board) stage.pages(after.pages)
    if (
      after.pictured !== before.pictured ||
      after.coming !== before.coming ||
      after.pages !== before.pages ||
      after.zoomedOut !== before.zoomedOut ||
      after.maker !== before.maker ||
      after.failed !== before.failed ||
      after.ask !== before.ask ||
      after.layout !== before.layout ||
      after.board !== before.board ||
      after.exporting !== before.exporting ||
      after.edits !== before.edits
    ) {
      stage.frames(framesOf(after))
    }
    if (
      after.view !== before.view ||
      after.layout !== before.layout ||
      after.screen !== before.screen ||
      after.hover !== before.hover ||
      after.selected !== before.selected ||
      after.moving !== before.moving ||
      after.board !== before.board ||
      after.unfound !== before.unfound ||
      after.exporting !== before.exporting ||
      (after.press?.moved ?? false) !== (before.press?.moved ?? false) ||
      after.picked !== before.picked ||
      after.using !== before.using ||
      // The element picked shows while its page does, and the page in use takes clicks and keys while it shows
      ((after.picked !== null || after.using !== null) && (after.pages !== before.pages || after.zoomedOut !== before.zoomedOut || after.failed !== before.failed))
    ) {
      paint(after)
    }
    if (after.using !== before.using) {
      const stopped = before.using
      const design = after.using === null ? undefined : after.designs.get(after.using)
      if (design !== undefined) toast(`Using ${design.name}: Escape, or a click outside it, stops`)
      // Its element picked moved while it was used: found again, after this render
      if (stopped !== null && after.using === null) queueMicrotask(() => findPicked(stopped))
    }
    if (after.edits !== before.edits || after.board !== before.board) {
      stage.edits(after.edits)
      // Each frame of the story takes them as it renders again: the panel reads them then
      if (after.edits !== before.edits) argsSoon()
    }
    if (after.edits !== before.edits) writeStore(editsKey, editsKept(after.edits), session)
    // After this render: the args of the design selected now, as its frame says them
    if (after.selected !== before.selected && after.selected !== null) queueMicrotask(() => readArgs(state.selected, true))
    if (panelChanged(before, after)) chrome.panel = panelOf(after, timeText)
    if (after.picking !== before.picking && after.picking !== null) {
      // After this render: the element there, read from its page
      const asked = after.picking
      queueMicrotask(() => {
        if (state.picking === asked) answerPick(asked)
      })
    }
    if (after.exporting !== before.exporting && job !== null) {
      // The image's page is ready to draw, or its design has gone
      const waiting = job
      if (after.exporting?.id !== waiting.id) {
        job = null
        waiting.reject(new Error("it's no longer on the canvas"))
      } else if (after.exporting.ready) {
        job = null
        void drawImage(waiting)
      }
    }
    if (
      after.board !== before.board ||
      after.layout !== before.layout ||
      after.filters !== before.filters ||
      after.hidden !== before.hidden ||
      after.folded !== before.folded ||
      after.searchFolded !== before.searchFolded ||
      after.unfound !== before.unfound ||
      after.search !== before.search ||
      after.selected !== before.selected
    ) {
      chrome.list = listOf(after)
    }
    if (after.hidden !== before.hidden) writeStore(hiddenKey, [...after.hidden])
    if (after.folded !== before.folded) writeStore(foldedKey, [...after.folded])
    if (after.progress !== before.progress) chrome.pictures = picturesNote(after.progress)
    if (after.filters !== before.filters) writeStore(filtersKey, after.filters, session)
    if (after.hover !== before.hover || after.selected !== before.selected || after.board !== before.board || after.using !== before.using) {
      // The design under the buttons over the canvas, which their Open link opens, and whether it's in use
      const id = actionsFor(after)
      chrome.open = id === null || !after.designs.has(id) ? null : openedAt(id)
      chrome.inUse = id !== null && id === after.using
    }
    if (after.selected !== before.selected || after.filters !== before.filters || after.board !== before.board) {
      const link = linkOf(after)
      if (location.search + location.hash !== link) history.replaceState(history.state, '', location.pathname + link)
    }
    if (after.filters !== before.filters || after.hidden !== before.hidden) {
      // The designs shown again may have pictures kept, or need theirs made
      queueMicrotask(() => void askPictures())
    }
    if (after.pictured !== before.pictured) {
      // A picture the canvas made: its image goes with it
      for (const [id, picture] of before.pictured) {
        if (picture.url.startsWith('blob:') && after.pictured.get(id)?.url !== picture.url) URL.revokeObjectURL(picture.url)
      }
    }
    if (after.picturing !== before.picturing) {
      // After this render: a picture that can't be started says so through dispatch
      for (const [id, taking] of after.picturing) if (before.picturing.get(id) !== taking) queueMicrotask(() => makePicture(id, taking))
      // Every picture made: the files they shared can go
      if (after.picturing.size === 0 && !picturesToMake(after)) forgetFiles()
    }
    if (after.view !== before.view) {
      clearTimeout(saveTimer)
      saveTimer = setTimeout(() => writeStore(storeKey, after.view), SAVE_MS)
    }
    if (
      after.selected !== before.selected ||
      after.picked !== before.picked ||
      after.layout !== before.layout ||
      after.query !== before.query ||
      after.filters !== before.filters ||
      after.hidden !== before.hidden ||
      after.board !== before.board
    ) {
      tellState()
    }
  }

  /** Writes what the canvas draws over its designs, and the zoom the toolbar says; the page in use takes clicks and keys. */
  function paint(shown: CanvasState): void {
    const drawn = overlay(shown)
    stage.paint(drawn)
    chrome.zoom = drawn.zoom
    use.live(drawn.live, drawn.live === null ? null : stage.page(drawn.live))
  }

  /** Tells the core the time when it asks: on the next frame, or at the moment it gave. */
  function schedule(): void {
    const next = nextTick(state)
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    if (next === 'frame') frame = requestAnimationFrame(tick)
    else if (next !== null) timer = setTimeout(tick, Math.max(0, next - performance.now()))
  }

  // ---------------------------------------------------------------- pictures from the server

  /** The picture last asked to show for each design key, so one that decodes late doesn't replace a newer one. */
  const latest = new Map<string, string>()

  /**
   * Shows a picture the server keeps, once its image has decoded: no blank between the one before and
   * it. Not for the designs the filters hide.
   */
  function showKept(key: string, kept: KeptPicture, ask: PictureAsk): void {
    const ids = (state.keys.get(key) ?? []).filter((id) => state.layout.designs.has(id))
    if (ids.length === 0 || ids.every((id) => state.pictured.get(id)?.url === kept.url)) return
    latest.set(key, kept.url)
    const image = new Image()
    image.src = kept.url
    void image
      .decode()
      .catch(() => {})
      .then(() => {
        if (latest.get(key) === kept.url) dispatch({ type: 'picture', ask, key, picture: kept, now: performance.now() })
      })
  }

  /** The last ask, to tell an answer that came too late. */
  let asked = ''

  /**
   * The pictures the server keeps for the designs as the canvas shows them now; then the ones missing
   * or out of date are made out of sight, nearest the middle of the screen first (or by the canvas).
   */
  async function askPictures(): Promise<void> {
    const ask = state.ask
    const key = JSON.stringify(ask)
    asked = key
    const list = await listPictures(ask)
    if (asked !== key) return // the mode changed meanwhile: asked again
    const kept = list?.pictures ?? {}
    dispatch({ type: 'pictures', ask, maker: list?.maker ? 'server' : 'canvas', kept, progress: list?.progress ?? { done: 0, total: 0 }, now: performance.now() })
    for (const [design, picture] of Object.entries(kept)) showKept(design, picture, ask)
    if (state.maker !== 'server') return
    const wanted = wantedPictures(state)
    if (wanted.length === 0) return
    if ((await wantPictures(ask, wanted)) === false) dispatch({ type: 'maker', maker: 'canvas', now: performance.now() })
  }

  // ---------------------------------------------------------------- saves

  /** A board to compare: without how tall its designs were last time, which changes with each picture made. */
  const boardJson = (one: Board) => JSON.stringify({ ...one, heights: undefined })
  /** The board shown, as the server gave it, to tell a new one from the same. */
  let shownBoard = boardJson(board)
  /** The fetches of the board so far, so one that comes back after a newer one is dropped. */
  let fetches = 0

  /**
   * Fetches the board, and shows it if it changed: designs added, gone, renamed or resized. False when
   * the server is gone.
   */
  async function refreshBoard(): Promise<boolean> {
    const fetch = ++fetches
    let next: Board
    try {
      next = await fetchBoard()
    } catch {
      return false // the server is gone: fetched again once it's back
    }
    const json = boardJson(next)
    if (fetch !== fetches || json === shownBoard) return true
    shownBoard = json
    dispatch({ type: 'board', board: next, now: performance.now() })
    void askPictures() // of the new designs, and of the ones of another size
    return true
  }

  /**
   * Files were saved (their addresses; null: any, as the server was gone): the pages that used one
   * load again, but for those that take the change themselves, the pictures out of date are made
   * again, and the design selected says what its view takes again, as no page uses a file of types.
   * A page that says its design has gone loads again too: it's on the canvas, so it's back.
   */
  function saved(files: readonly string[] | null): void {
    forgetFiles() // the pictures the canvas makes read them afresh
    const paths = files === null ? null : new Set(files)
    const ids: string[] = []
    for (const id of state.pages.keys()) {
      const iframe = stage.page(id)
      if (iframe === null) continue
      const isUsed = () => !state.designs.get(id)?.updatesItself && (paths === null || pageUses(iframe, paths))
      if (isGone(iframe) || isUsed()) ids.push(id)
    }
    if (ids.length > 0) {
      dispatch({ type: 'reload', ids, now: performance.now() })
      for (const id of ids) stage.reload(id)
    }
    readArgs(state.selected, true)
    void askPictures()
  }

  // ---------------------------------------------------------------- pictures made by the canvas

  /** Makes a picture of a page the core says, sharp up to PICTURE_ZOOM at the screen's density. */
  function makePicture(id: string, taking: Picturing): void {
    const iframe = stage.page(id)
    const design = state.designs.get(id)
    const ask = state.ask
    const failed = () => dispatch({ type: 'picture-not-made', id, load: taking.load, now: performance.now() })
    if (iframe === null || design === undefined) {
      failed()
      return
    }
    void (async () => {
      let url = ''
      let blob: Blob | null = null
      let since = 0
      try {
        const started = iframe.contentWindow!.performance.timeOrigin
        since = Math.floor(Math.max(started, Date.now() - TAKES_MS)) // the page may not have the saves since
        const canvas = await drawDesign(iframe, { width: taking.width, height: taking.height, scale: ask.scale })
        blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
        canvas.width = 0 // its pixels can go
        if (blob === null) throw new Error('no picture')
        url = URL.createObjectURL(blob)
        const image = new Image()
        image.src = url
        await image.decode() // so it shows at once
        // Its page loaded again meanwhile: this is of the one before, or of what was left of it
        if (iframe.contentWindow!.performance.timeOrigin !== started) throw new Error('its page loaded again')
      } catch {
        if (url !== '') URL.revokeObjectURL(url)
        failed()
        return
      }
      const files = filesOf(iframe.contentWindow!)
      dispatch({ type: 'picture-made', id, ask, url, ...taking, now: performance.now() })
      if (state.pictured.get(id)?.url !== url) {
        URL.revokeObjectURL(url) // its page changed while it was made
        return
      }
      // Kept for the next visit
      void keepPicture({ design: designKey(design), ...ask, height: taking.height, files, since, type: blob.type, image: await base64(blob) }).catch(() => {})
    })()
  }

  // ---------------------------------------------------------------- picking, and what the canvas shows

  /** A design's page, when it's loaded in its frame and the canvas can read it. */
  function documentOf(id: string): Document | null {
    try {
      return stage.page(id)?.contentDocument ?? null
    } catch {
      return null // another site's page
    }
  }

  /** The element under the point a click asked for, in its design's page; none on the page's own background. */
  function answerPick({ id, point }: Picking): void {
    const doc = documentOf(id)
    const found = doc?.elementFromPoint(point.x, point.y) ?? null
    const element = found === null || found === doc?.documentElement || found === doc?.body ? null : described(found, generatedPattern(state.board.generatedClasses))
    dispatch({ type: 'picked', id, element, now: performance.now() })
  }

  /** The element picked in a design, found again by its selector in its page as it is now: where it is, or gone. */
  function findPicked(id: string): void {
    const { picked } = state
    const doc = picked?.id === id ? documentOf(id) : null
    if (picked === null || doc === null) return
    let found: Element | null = null
    try {
      found = doc.querySelector(picked.selector)
    } catch {
      // not a selector that page can read
    }
    dispatch({ type: 'picked', id, element: found === null ? null : described(found, generatedPattern(state.board.generatedClasses)), now: performance.now() })
  }

  /** The report the server was last told, as JSON, and whether to tell it again whatever it is. */
  let told = ''
  let tellAnyway = false
  let stateTimer: ReturnType<typeof setTimeout> | undefined

  /**
   * Tells the server what the canvas shows, once it has stopped changing STATE_MS, if that's new to
   * it; `anyway`: whatever it is (the tab got the focus, or connected).
   */
  function tellState(anyway = false): void {
    tellAnyway ||= anyway
    clearTimeout(stateTimer)
    stateTimer = setTimeout(() => {
      const report = stateReport(state)
      const json = JSON.stringify(report)
      if (json === told && !tellAnyway) return
      told = json
      tellAnyway = false
      // Not taken: the server is gone, or hasn't seen the tab connect yet. Told again when it does.
      void reportState(TAB, report, document.hasFocus()).catch(() => false)
    }, STATE_MS)
  }

  // Before the first paint, so the stage starts from what the core says rather than from nothing.
  // The canvas opens on its view before the designs come, so no page loads for a view it won't show.
  // A link to a design opens on it, else on the view of last time; back from a design's own page, on
  // the view of last time, if the design shows in it. The board and the link go in together, so no
  // page loads for a view the link moves from.
  paint(state)
  const link = hashName()
  const back = readStore(backKey, session) === true
  forgetStore(backKey, session)
  dispatch({ type: 'open', view: link === '' || back ? savedView(readStore(storeKey)) : null, now: performance.now() })
  const opening = state
  state = update(state, { type: 'board', board, now: performance.now() })
  if (link !== '') state = update(state, { type: 'link', name: link, open: true, kept: back, now: performance.now() })
  render(opening, state)
  schedule()
  addEventListener('hashchange', () => {
    const name = hashName()
    if (name !== '') dispatch({ type: 'link', name, open: false, now: performance.now() })
  })
  wire({ viewport }, dispatch)
  // The page's buttons and the list's search, which did nothing until now
  chrome.onGo = ({ id }) => dispatch({ type: 'go', id, now: performance.now() })
  chrome.onFold = ({ ids, folded }) => dispatch({ type: 'fold', ids, folded, now: performance.now() })
  chrome.onHide = ({ ids, hidden }) => dispatch({ type: 'hide', ids, hidden, now: performance.now() })
  chrome.onSolo = ({ id }) => dispatch({ type: 'solo', id, now: performance.now() })
  chrome.onSearch = ({ text }) => dispatch({ type: 'search', text, now: performance.now() })
  chrome.onFilter = ({ kind, name, shown }) => dispatch({ type: 'filter', kind, name, shown, now: performance.now() })
  chrome.onToggleList = () => showList(!chrome.listShown)
  chrome.onZoomOut = () => dispatch({ type: 'zoom', factor: 1 / ZOOM_STEP, now: performance.now() })
  chrome.onZoomTo = ({ text }) => {
    // What isn't a zoom changes nothing: the field shows the zoom again
    const zoom = typedZoom(text)
    if (zoom !== null) dispatch({ type: 'zoom-to', zoom, now: performance.now() })
  }
  chrome.onZoomIn = () => dispatch({ type: 'zoom', factor: ZOOM_STEP, now: performance.now() })
  chrome.onFitAll = () => dispatch({ type: 'fit', target: 'all', now: performance.now() })
  chrome.onReload = () => void reloadAll()
  chrome.onHelp = () => showHelp(!chrome.help)
  chrome.onCopy = () => copyImage(actionsFor(state))
  chrome.onSave = ({ choose }) => saveImage(actionsFor(state), choose)
  chrome.onUse = () => toggleUse(actionsFor(state))
  chrome.onTogglePanel = () => showPanel(!chrome.panelShown)
  chrome.onPanelUse = () => toggleUse(state.selected)
  chrome.onClosePanel = () => showPanel(false)
  chrome.onEditArg = ({ name, value }) => {
    const ref = selectedRef()
    const args = argsNow(state.selected)
    if (ref !== null) dispatch({ type: 'edit', ref, name, value, ...(args === undefined ? {} : { args }), now: performance.now() })
  }
  chrome.onLeaveOut = ({ name }) => {
    if (state.selected !== null) dispatch({ type: 'leave-out', id: state.selected, name, now: performance.now() })
  }
  chrome.onResetArg = ({ name }) => {
    const ref = selectedRef()
    if (ref !== null) dispatch({ type: 'reset-args', ref, names: [name], now: performance.now() })
  }
  chrome.onResetArgs = () => {
    const ref = selectedRef()
    if (ref !== null) dispatch({ type: 'reset-args', ref, names: null, now: performance.now() })
  }
  chrome.onTry = ({ label }) => {
    if (state.selected !== null) dispatch({ type: 'try', id: state.selected, label, now: performance.now() })
  }
  chrome.onClearEvents = () => {
    if (state.selected !== null) dispatch({ type: 'clear-events', id: state.selected, now: performance.now() })
  }

  listen(
    {
      connected(again) {
        // A server that started again knows nothing of this tab
        tellState(true)
        if (!again) return
        // Files may have changed while the server was gone
        void refreshBoard()
        saved(null)
      },
      board() {
        void refreshBoard()
      },
      files(files) {
        saved(files)
      },
      picture(event) {
        const ask = pictureParams(event)
        if (!sameAsk(ask, state.ask)) return // another canvas's
        if (event.failed) dispatch({ type: 'picture-failed', ask, key: event.design, now: performance.now() })
        else if (typeof event.url === 'string') showKept(event.design, { url: event.url, height: Number(event.height) || 0, fresh: event.fresh !== false }, ask)
      },
      pictures(event) {
        const progress = { done: Number(event.done) || 0, total: Number(event.total) || 0 }
        dispatch({ type: 'progress', progress, ...(event.maker === false ? { maker: 'canvas' as const } : {}), now: performance.now() })
      },
    },
    TAB,
  )
  // With several canvases open, the one used last answers melzin state
  addEventListener('focus', () => tellState(true))
  void askPictures()
  // Pages that follow the system's mode look otherwise in the other
  dark.addEventListener('change', () => {
    dispatch({ type: 'ask', ask: currentAsk(), now: performance.now() })
    void askPictures()
  })
}

/** Whether what the panel shows changed: the design selected, its use, its story's edits, its log or its args. */
function panelChanged(before: CanvasState, after: CanvasState): boolean {
  if (after.selected !== before.selected || after.using !== before.using || after.board !== before.board || after.edits !== before.edits) return true
  const id = after.selected
  return id !== null && (after.logs.get(id) !== before.logs.get(id) || after.args.get(id) !== before.args.get(id) || after.offers.get(id) !== before.offers.get(id))
}

/** px: the room this browser's scrollbars take from a page; none when it draws them over the page. */
function scrollbarWidth(): number {
  const probe = document.createElement('div')
  probe.style.cssText = 'position: absolute; top: -200px; width: 100px; height: 100px; overflow: scroll; visibility: hidden'
  document.body.append(probe)
  const width = probe.offsetWidth - probe.clientWidth
  probe.remove()
  return width
}

/**
 * An element of a page as the canvas names it: a selector that finds it alone, without the classes
 * the build makes up (`generated`, the board's), a bit of its text, its box in the page's px, and
 * where it's written, when the page says.
 */
function described(el: Element, generated: RegExp | undefined): PageElement {
  const { x, y, width, height } = el.getBoundingClientRect()
  const source = writtenAt(el)
  return { selector: selectorOf(el, generated), text: textOf(el), box: { x, y, width, height }, ...(source === null ? {} : { source }) }
}

/**
 * Where an element is written, as its page says on `window.__melzin`: a story's frame does, through
 * its renderer. Null when the page doesn't say, or says something that isn't a place.
 */
function writtenAt(el: Element): Source | null {
  try {
    const said = (el.ownerDocument.defaultView as (Window & { __melzin?: { sourceOf?: unknown } }) | null)?.__melzin
    return typeof said?.sourceOf === 'function' ? sourceSaid(said.sourceOf(el)) : null
  } catch {
    return null // the page's own code failed
  }
}

/** The page a design opens on by itself, beside its panel. */
function openedAt(id: string): string {
  return DESIGN_PATH + hashOf(id)
}

/** A view saved last time, if it's one. */
function savedView(value: unknown): View | null {
  if (value === null || typeof value !== 'object') return null
  const { x, y, z } = value as Partial<View>
  if (![x, y, z].every((number) => typeof number === 'number' && Number.isFinite(number)) || z! <= 0) return null
  return { x: x!, y: y!, z: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z!)) }
}

void start()
