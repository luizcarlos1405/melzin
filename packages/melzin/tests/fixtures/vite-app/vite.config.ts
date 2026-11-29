import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig, type Plugin } from 'vite'

/** A plugin the app's components need: `virtual:greeting` exists only with it. */
function greeting(): Plugin {
  return {
    name: 'app-greeting',
    resolveId: (id) => (id === 'virtual:greeting' ? '\0virtual:greeting' : undefined),
    load: (id) => (id === '\0virtual:greeting' ? 'export default "Hello from the app\'s Vite config"' : undefined),
  }
}

export default defineConfig({
  plugins: [svelte(), greeting()],
  server: { port: 5999 },
})
