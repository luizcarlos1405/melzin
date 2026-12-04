// The canvas's keys (see core/keys.ts), but for the ones typed in a field, pressed with Alt, Ctrl
// or ⌘, or taken by what has the focus: Enter on a button or a link is theirs. A key pressed in a
// design's page stays in its frame.

import { commandOf, type Command } from '../core/keys.ts'

/** Calls `run` with what each key pressed on the canvas's page does; it says whether it did it. */
export function listenKeys(run: (command: Command) => boolean): void {
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    const command = commandOf({ key: event.key, code: event.code, shift: event.shiftKey })
    if (command === null || (command === 'open' && target?.closest('button, a'))) return
    if (run(command)) event.preventDefault()
  })
}
