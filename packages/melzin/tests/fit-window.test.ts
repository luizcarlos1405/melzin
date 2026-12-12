// The commands' fit (server/fit.ts) with a stand-in tab, whose page answers its window only once it
// has settled in it, as a script does: so what the page does in each window is known, and a page that
// never settles can be followed to its end.

import { expect, test } from 'bun:test'
import type { Opened } from '../src/canvas/core/fit.ts'
import type { Inspector } from '../src/canvas/core/inspector.ts'
import { fitWindow, type Fitting } from '../src/canvas/server/fit.ts'

/**
 * A tab built in a window `built` px tall, whose page opens nothing and has a hero a script makes as
 * tall as the window once it has settled in it, with 200 px under it. Measured as soon as its window
 * changes, its hero is as tall as the window it last settled in.
 */
function heroTab(built: number): Fitting & { height: number } {
  const nothing: Opened = { bottom: 0, placed: 0, boxes: [], fallbacks: false }
  let hero = built
  const tab = {
    height: built,
    async call(name: keyof Inspector): Promise<unknown> {
      if (name === 'openIn') return nothing
      if (name === 'contentIn') return hero + 200
      if (name === 'contentHeight') return Math.max(tab.height, hero + 200)
      if (name === 'changed') return true
      if (name === 'sized') hero = tab.height
      return undefined
    },
    async resize(height: number) {
      tab.height = height
    },
    async settle() {
      hero = tab.height
    },
  }
  return tab as unknown as Fitting & { height: number }
}

test('a page that never settles, with nothing open, ends as tall as its content in the window it starts in, once it has settled there', async () => {
  // Fitted from its content measured at once, it would grow 200 px with each window: 1044, 1244, 1444
  const tab = heroTab(844)
  expect(await fitWindow(tab, 100, 844, 16_384)).toBe(300)
  expect(tab.height).toBe(300)
})
