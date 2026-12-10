// The canvas's controls that are Svelte views (../ui, decision 17), mounted in the canvas's page. A
// .svelte.ts module: Melzin's build compiles it, and the views, with its own Svelte (build.ts), never
// the project's. This module and the views are the only parts of the canvas that know Svelte.

import { mount } from 'svelte'
import Shortcuts from '../ui/Shortcuts.svelte'

/** Puts the shortcuts in the canvas, before `before`, hidden until ? shows them, and gives their box. */
export function mountShortcuts(canvas: HTMLElement, before: Element): HTMLElement {
  mount(Shortcuts, { target: canvas, anchor: before })
  const help = canvas.querySelector<HTMLElement>('#help')
  if (help === null) throw new Error('The shortcuts have no #help')
  help.hidden = true
  return help
}
