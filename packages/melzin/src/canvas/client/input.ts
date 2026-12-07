// The canvas's input: the wheel, a trackpad's pinch, drags and clicks, touch, the toolbar, and the
// window's size. Each becomes an event for the core, with the time it happened.

import { ZOOM_STEP } from '../core/camera.ts'
import type { CanvasEvent } from '../core/state.ts'
import type { Point } from '../core/types.ts'

export interface InputElements {
  viewport: HTMLElement
  zoomIn: HTMLElement
  zoomOut: HTMLElement
  zoom: HTMLElement
  fitAll: HTMLElement
}

/** Over these, the canvas's input is theirs. */
const CONTROLS = '.toolbar, .help, .notice, .empty'
/** A design's buttons. The wheel still moves the canvas over them, since that can bring them under the pointer. */
const BUTTONS = '.actions'

/** Safari's pinch on a trackpad. */
interface GestureEvent extends UIEvent {
  scale: number
  clientX: number
  clientY: number
}

/** Listens to the canvas's input and sends each event on as the core's. */
export function wire(elements: InputElements, dispatch: (event: CanvasEvent) => void): void {
  const { viewport } = elements
  const now = () => performance.now()
  const local = (event: { clientX: number; clientY: number }): Point => {
    const box = viewport.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const isOver = (event: Event, selector: string) => event.target instanceof Element && event.target.closest(selector) !== null
  const onCanvas = (event: Event) => !isOver(event, `${CONTROLS}, ${BUTTONS}`)
  let spaceDown = false
  const space = (down: boolean) => {
    spaceDown = down
    viewport.classList.toggle('is-space', down)
  }

  viewport.addEventListener(
    'wheel',
    (event) => {
      if (isOver(event, CONTROLS)) return
      event.preventDefault()
      const { x, y } = local(event)
      dispatch({
        type: 'wheel',
        x,
        y,
        dx: event.deltaX,
        dy: event.deltaY,
        mode: event.deltaMode as 0 | 1 | 2,
        zoom: event.ctrlKey || event.metaKey,
        shift: event.shiftKey,
        now: now(),
      })
    },
    { passive: false },
  )
  // Ctrl + scroll and pinches anywhere else, like the toolbar, would zoom the whole page.
  document.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey || event.metaKey) event.preventDefault()
    },
    { passive: false },
  )

  // Safari sends a trackpad's pinches as gestures instead of Ctrl + wheel.
  document.addEventListener('gesturestart', (event) => event.preventDefault())
  viewport.addEventListener('gesturestart', (event) => {
    event.preventDefault()
    dispatch({ type: 'gesturestart', now: now() })
  })
  viewport.addEventListener('gesturechange', (event) => {
    event.preventDefault()
    const gesture = event as GestureEvent
    dispatch({ type: 'gesturechange', point: local(gesture), scale: gesture.scale, now: now() })
  })

  viewport.addEventListener('pointerdown', (event) => {
    if (!onCanvas(event) || (event.button !== 0 && event.button !== 1)) return
    event.preventDefault() // no text selection, no middle-click autoscroll
    viewport.focus({ preventScroll: true })
    viewport.setPointerCapture(event.pointerId)
    dispatch({
      type: 'pointerdown',
      pointer: event.pointerId,
      point: local(event),
      pan: event.button === 1 || spaceDown,
      touch: event.pointerType !== 'mouse',
      now: now(),
    })
  })
  viewport.addEventListener('pointermove', (event) => {
    dispatch({ type: 'pointermove', pointer: event.pointerId, point: local(event), hover: event.pointerType === 'mouse' && onCanvas(event), now: now() })
  })
  const release = (event: PointerEvent) => {
    dispatch({ type: 'pointerup', pointer: event.pointerId, point: local(event), cancel: event.type === 'pointercancel', now: now() })
  }
  viewport.addEventListener('pointerup', release)
  viewport.addEventListener('pointercancel', release)
  viewport.addEventListener('pointerleave', () => dispatch({ type: 'pointerleave', now: now() }))
  viewport.addEventListener('dblclick', (event) => {
    if (onCanvas(event)) dispatch({ type: 'dblclick', point: local(event), now: now() })
  })

  // Space held: a drag pans, wherever it starts.
  document.addEventListener('keydown', (event) => {
    if (event.key !== ' ' && event.code !== 'Space') return
    if (event.target instanceof Element && event.target.closest('button, a, input, textarea, select, [contenteditable]') !== null) return
    event.preventDefault()
    space(true)
  })
  document.addEventListener('keyup', (event) => {
    if (event.key === ' ' || event.code === 'Space') space(false)
  })
  window.addEventListener('blur', () => space(false))

  // A design calling scrollIntoView() or focus() scrolls every box around its frame. The canvas clips
  // instead of scrolling (canvas.css); where clip isn't supported, the scroll is put back.
  viewport.addEventListener('scroll', () => {
    viewport.scrollLeft = 0
    viewport.scrollTop = 0
  })
  window.addEventListener('scroll', () => window.scrollTo(0, 0))

  new ResizeObserver(() => {
    dispatch({ type: 'resize', screen: { width: viewport.clientWidth, height: viewport.clientHeight }, now: now() })
  }).observe(viewport)

  elements.zoomIn.addEventListener('click', () => dispatch({ type: 'zoom', factor: ZOOM_STEP, now: now() }))
  elements.zoomOut.addEventListener('click', () => dispatch({ type: 'zoom', factor: 1 / ZOOM_STEP, now: now() }))
  elements.zoom.addEventListener('click', () => dispatch({ type: 'actual-size', now: now() }))
  elements.fitAll.addEventListener('click', () => dispatch({ type: 'fit', target: 'all', now: now() }))
}
