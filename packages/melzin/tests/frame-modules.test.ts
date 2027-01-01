// What Vite's module graph says of the frames (frame-modules.ts): the modules that nothing imports, which a page can have
// all the same. live.test.ts sees what becomes of them in a browser.

import { expect, test } from 'bun:test'
import type { EnvironmentModuleNode } from 'vite'
import { FRAME_MODULE, letGo } from '../src/frame-modules.ts'

/** A module as Vite has it once it's saved, with those it imports. */
const saved = (url: string, ...imports: EnvironmentModuleNode[]) => {
  const module = { id: url, url, importers: new Set(), importedModules: new Set(imports), lastHMRTimestamp: 2, lastInvalidationTimestamp: 1 } as unknown as EnvironmentModuleNode
  for (const each of imports) each.importers.add(module)
  return module
}
/** The module of a story file's frames. */
const framesOf = (file: string, ...imports: EnvironmentModuleNode[]) => saved(`\0${FRAME_MODULE}?file=${file}`, ...imports)

test('a module that nothing imports is as one that was never loaded, and told by its address', () => {
  const invalidated: string[] = []
  const graph = { invalidateModule: ({ url }: EnvironmentModuleNode) => void invalidated.push(url) }
  const loaded = (url: string, ...imports: EnvironmentModuleNode[]): EnvironmentModuleNode => Object.assign(saved(url, ...imports), { isSelfAccepting: false })
  const shared = loaded('/shared.js')
  const card = loaded('/Card.svelte', shared)
  Object.assign(framesOf('Card.stories.js', card), { isSelfAccepting: true })
  const script = loaded('/script.js', loaded('/part.js', shared))
  // Used by the card's frames, and by a script that a page loads by its address, through another module
  expect(letGo([shared], graph)).toEqual({ modules: [shared], addresses: ['/script.js'] })
  expect([script.isSelfAccepting, card.isSelfAccepting, shared.isSelfAccepting]).toEqual([undefined, false, false])
  expect(invalidated).toEqual(['/script.js'])
  // Also once it's let go, as a page may have asked for it meanwhile in vain
  expect(letGo([script], graph).addresses).toEqual(['/script.js'])
  expect(letGo([card], graph)).toEqual({ modules: [card], addresses: [] })
  // What a worker runs, nothing starts anew but its page, and a stylesheet takes its own saves
  const worker = loaded('/work.js?worker_file&type=module')
  const sheet = Object.assign(saved('/linked.css?direct'), { isSelfAccepting: true })
  expect(letGo([worker, sheet], graph)).toEqual({ modules: [worker, sheet], addresses: [] })
  // So does one that a script imports, which has nothing to do for it
  const page = loaded('/page.js', sheet)
  expect(letGo([sheet], graph)).toEqual({ modules: [sheet], addresses: [] })
  expect(page.isSelfAccepting).toBe(false)
  // What a stylesheet imported, which has no id: Vite would have every page load again for it
  const imported = Object.assign(loaded('/old.css'), { id: null })
  expect(letGo([imported], graph)).toEqual({ modules: [], addresses: [] })
})
