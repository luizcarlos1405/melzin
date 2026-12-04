// The app's bundler and Melzin's Vite server load the CSS a module imports; TypeScript only needs to
// know that such imports exist.
declare module '*.css' {}
