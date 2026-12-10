// What TypeScript 7, which checks the rest of the package, makes of the canvas's views (../ui): it
// can't read a .svelte file, so a view is any component to it. svelte-check reads the views, and the
// module that mounts them, with their types, on TypeScript 6 (tsconfig.svelte.json).

declare module '*.svelte' {
  import type { Component } from 'svelte'
  const view: Component<any>
  export default view
}
