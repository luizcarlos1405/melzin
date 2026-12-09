// Plain JavaScript, and no import of melzin, since the fixture has no node_modules of its own.
export default {
  views: ['src/**/*.svelte', 'pages/**/*.html', 'board/home.html', '!src/drafts/**'],
  html: 'board',
  themes: ['light', 'dark'],
}
