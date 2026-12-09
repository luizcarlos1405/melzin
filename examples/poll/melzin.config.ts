// What Melzin can't infer: the views that need no stories file (decision 16). Header.svelte takes no
// props, so the canvas shows it as its own AsDesigned, the design as it ships. Poll.svelte takes props,
// and shows through its stories.

import { defineConfig } from 'melzin/config'

export default defineConfig({ views: 'src/**/*.svelte' })
