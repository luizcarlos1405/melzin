// Where the keyboard goes on from in the panel, once a key has pressed a button that's gone with it, like the
// cross of an arg left out, or that can't be pressed again, like the one that takes out a list's items at the
// fewest. The browser lets go of the focus then, and the next Enter would be the canvas's, which opens the
// design on its own. So the focus goes to the control nearest to where the button was.

import { tick } from 'svelte'

const CONTROLS = ':is(button, input, select, textarea):not(:disabled)'

/** What a click does for what has the buttons in it: one of the mouse's leaves the focus to the browser. */
export async function keepFocus(event: MouseEvent): Promise<void> {
  const all = event.currentTarget
  const pressed = event.target instanceof Element ? event.target.closest('button') : null
  // A key's has no count of clicks
  if (event.detail !== 0 || pressed === null || !(all instanceof Element)) return
  // What it's in, from the nearest out, with the place there of what holds it
  const around: { element: Element; place: number }[] = []
  for (let held: Element = pressed; held !== all && held.parentElement !== null; held = held.parentElement) {
    around.push({ element: held.parentElement, place: [...held.parentElement.children].indexOf(held) })
  }
  await tick()
  if (pressed.isConnected && !pressed.disabled) return
  for (const { element, place } of around) {
    if (!element.isConnected) continue
    const near = element.children[Math.min(place, element.children.length - 1)]
    const control = near?.matches(CONTROLS) ? near : (near?.querySelector(CONTROLS) ?? element.querySelector(CONTROLS))
    if (control instanceof HTMLElement) return control.focus()
  }
}
