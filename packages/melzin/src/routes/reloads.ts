// The pages check, shot and inspect use, used again when Vite loads the pages open again meanwhile.
// Vite does when it optimizes a package that a page imports for the first time and that changes the
// packages it optimized before, and the server does when the preview file changes (server.ts). Then
// a page that was being checked looks broken, and so does one that loaded some modules from before
// and some from after: it shows nothing, throws as it renders, or never settles. Its design may have
// changed nothing, so the command uses its page again once Vite is done, rather than say it's broken.

import type { Design } from '../canvas/core/types.ts'
import { NoBrowser, type OpenOptions, type OpenPage, type Pages } from '../canvas/server/pages.ts'
import type { RoutesContext } from './index.ts'

/** The most times a design's page is loaded for one use: Vite may load the pages again for a package, then for another. */
export const MOST_LOADS = 3

/** The pages, where one that Vite loads again while it loads or is used is used again, up to MOST_LOADS times. */
export function throughReloads(pages: Pages, server: Pick<RoutesContext, 'reloadedAt' | 'optimized'>): Pages {
  return {
    get tabs() {
      return pages.tabs
    },
    browser: () => pages.browser(),
    close: () => pages.close(),
    async use<T>(design: Design, options: OpenOptions, use: (page: OpenPage) => Promise<T>): Promise<T> {
      for (let loads = 1; ; loads++) {
        // When the page began to load, as its facts say once it has. Until then, when it was asked
        // for, as it may wait for a tab: a page that never loaded is used again after any reload.
        let loading = performance.now()
        const again = () => loads < MOST_LOADS && server.reloadedAt() > loading && options.signal?.aborted !== true
        try {
          const result = await pages.use(design, options, (page) => {
            loading = performance.now() - page.facts.ms
            return use(page)
          })
          if (!again()) return result
        } catch (error) {
          // A browser that can't be opened isn't the page's doing
          if (error instanceof NoBrowser || !again()) throw error
        }
        await server.optimized()
      }
    },
  }
}
