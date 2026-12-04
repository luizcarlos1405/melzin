// Types for the stylesheets a Svelte project imports for their side effects, which Melzin's Vite
// server (and most bundlers) load. Add them with "types": ["melzin/client"] in tsconfig.json, or with
// /// <reference types="melzin/client" /> in a .d.ts file. vite/client declares these too, and more.
declare module '*.css' {}
declare module '*.scss' {}
declare module '*.sass' {}
declare module '*.less' {}
declare module '*.styl' {}
declare module '*.stylus' {}
declare module '*.pcss' {}
declare module '*.sss' {}
