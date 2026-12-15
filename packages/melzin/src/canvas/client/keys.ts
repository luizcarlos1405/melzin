// The canvas's keys (see core/keys.ts), but for the ones typed in a field, pressed with Alt, or taken
// by what has the focus: Enter on a button or a link is theirs. With Ctrl or ⌘ only C is the canvas's,
// and only while no text is selected on its page: then it's the browser's copy, as anywhere. The
// designs' pages get none: the keyboard stays on the canvas, but for the design in use (use.ts).

import { commandOf, type Command } from '../core/keys.ts'

/** Calls `run` with what each key pressed on the canvas's page does; it says whether it did it. */
export function listenKeys(run: (command: Command) => boolean): void {
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey) return
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    const command = commandOf({ key: event.key, code: event.code, shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey })
    if (command === null || (command === 'open' && target?.closest('button, a'))) return
    if (command === 'copy-reference' && document.getSelection()?.isCollapsed === false) return
    if (run(command)) event.preventDefault()
  })
}

/**
 * Keeps the keyboard on the canvas. The designs' pages have a focus of their own (focus.ts), but the
 * browser still gives one the tab's by itself, as when a dialog opens in it: the page's own goes where
 * the browser put it, and what had the tab's on the canvas gets it back. The page of the design in use
 * keeps it: its frame says data-focus="tab".
 */
export function keepKeyboard(): void {
  // Where the tab's focus is in a page, whose own document.activeElement says where the page's is
  const tabsIn = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement')!.get as (this: Document) => HTMLElement | null
  let had = document.activeElement as HTMLElement | null
  // Once the focus has moved: while it does, nothing has it
  const check = () =>
    queueMicrotask(() => {
      const has = document.activeElement as HTMLElement | null
      if (!(has instanceof HTMLIFrameElement)) {
        had = has
        return
      }
      if (has.dataset.focus === 'tab') return
      const page = has.contentDocument // null for another site's
      if (page !== null) tabsIn.call(page)?.focus({ preventScroll: true })
      window.focus()
      had?.focus({ preventScroll: true })
    })
  window.addEventListener('focus', check, true)
  window.addEventListener('blur', check, true)
}
