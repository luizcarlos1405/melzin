// The app's bundler and Melzin's Vite server load the CSS a module imports, and melzin/client tells
// TypeScript that such imports exist. Not vite/client: its ImportMeta.hot clashes with bun-types'.
/// <reference types="melzin/client" />
