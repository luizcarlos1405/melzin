// Melzin designs its own canvas (decision 17): the canvas's controls are views in src/canvas/ui, and
// `bun run canvas` here shows them on Melzin's own canvas, as a project's views show on theirs. The
// canvas is a page for a desktop or a phone, in one dark look, so it shows at those two sizes and in
// no themes.

import { defineConfig } from 'melzin/config'

export default defineConfig({
  stories: 'src/canvas/ui/**/*.stories.ts',
  views: 'src/canvas/ui/**/*.svelte',
  sizes: { tablet: false },
  themes: false,
})
