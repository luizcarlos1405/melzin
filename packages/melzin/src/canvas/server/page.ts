// The canvas's page, which the client (client/canvas.ts) fills with the board's designs, and the page
// the browser out of sight makes pictures in (client/maker.ts).

import { ASSETS_PATH } from '../paths.ts'

/** Melzin's mark: brackets, and a drop of honey. */
const MARK = `<defs><linearGradient id="honey" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FDE68A"/><stop offset=".4" stop-color="#FBBF24"/><stop offset=".75" stop-color="#F59E0B"/><stop offset="1" stop-color="#D97706"/></linearGradient></defs><g class="b" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><path d="M36 15.4H30L10 50L30 84.6H36"/><path d="M64 15.4H70L90 50L70 84.6H64"/></g><path d="M50 31C50 31 37 46 37 55A13 13 0 0 0 63 55C63 46 50 31 50 31Z" fill="url(#honey)"/>`

/** The mark as the tab's icon: brackets in cream on a dark tab bar, else in brown. */
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>.b{stroke:#6B3410}@media (prefers-color-scheme:dark){.b{stroke:#FFF3D6}}</style>${MARK}</svg>`

const ICONS = {
  list: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  unfold: '<path d="m7 15 5 5 5-5M7 9l5-5 5 5"/>',
  fold: '<path d="m7 20 5-5 5 5M7 4l5 5 5-5"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="M10.73 5.08a10.74 10.74 0 0 1 11.2 6.57 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-1.44 2.49M14.08 14.16a3 3 0 0 1-4.24-4.24M17.48 17.5a10.75 10.75 0 0 1-15.42-5.15 1 1 0 0 1 0-.7 10.75 10.75 0 0 1 4.45-5.14M2 2l20 20"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  sizes: '<path d="M18 8V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h8M10 19v-4M7 19h5"/><rect width="6" height="10" x="16" y="12" rx="2"/>',
  themes: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
  open: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  reload: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  save: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
}

/** The shortcuts the help lists: what to press, and what it does. */
const SHORTCUTS: [keys: string, does: string][] = [
  ['Click', 'Select a design; in the one selected, pick an element'],
  ['Drag, <kbd>Space</kbd> + drag', 'Move around'],
  ['Scroll (<kbd>Shift</kbd>: sideways)', 'Move around'],
  ['<kbd>Ctrl</kbd>/<kbd>⌘</kbd> + scroll, pinch', 'Zoom'],
  ['<kbd>+</kbd> <kbd>−</kbd>', 'Zoom in, out'],
  ['<kbd>Shift</kbd> + <kbd>0</kbd>', 'Actual size'],
  ['<kbd>Shift</kbd> + <kbd>1</kbd>', 'Fit everything'],
  ['<kbd>Shift</kbd> + <kbd>2</kbd>, double-click', 'Fit the design'],
  ['<kbd>←</kbd> <kbd>→</kbd>', 'Previous, next design'],
  ['<kbd>↑</kbd> <kbd>↓</kbd>', 'The design above, below'],
  ['<kbd>Enter</kbd>', 'Open the design on its own'],
  ['<kbd>C</kbd> <kbd>S</kbd>', 'Copy, save the design as an image'],
  ['<kbd>/</kbd>', 'Search'],
  ['<kbd>R</kbd>', 'Reload the designs'],
  ['<kbd>\\</kbd>', 'Show or hide the list'],
  ['<kbd>Esc</kbd>', 'Drop the element picked, deselect, then clear the search'],
]

const icon = (name: keyof typeof ICONS) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`

export function canvasHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Melzin</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(FAVICON)}">
<link rel="stylesheet" href="${ASSETS_PATH}canvas.css">
<script type="module" src="${ASSETS_PATH}canvas.js"></script>
</head>
<body>
<div class="app" id="app">
<aside class="sidebar" aria-label="Designs">
  <div class="brand"><svg class="brand-mark" viewBox="0 0 100 100" aria-hidden="true">${MARK}</svg><span>Melzin</span></div>
  <header class="sidebar-head"><h1 id="title">Designs</h1><span class="count" id="count"></span></header>
  <div class="search">
    ${icon('search')}
    <input type="search" id="search" placeholder="Search" aria-label="Search the designs" autocomplete="off" spellcheck="false">
    <kbd aria-hidden="true">/</kbd>
  </div>
  <div class="sections-bar" id="sections-bar" hidden>
    <span class="sections-label">Sections</span>
    <div class="sections-tools" role="group" aria-label="Every section">
      <button class="mini" id="unfold-all" type="button" title="Unfold every section" aria-label="Unfold every section">${icon('unfold')}</button>
      <button class="mini" id="fold-all" type="button" title="Fold every section" aria-label="Fold every section">${icon('fold')}</button>
      <span class="mini-gap" aria-hidden="true"></span>
      <button class="mini" id="show-all" type="button" title="Show every section on the canvas" aria-label="Show every section">${icon('eye')}</button>
      <button class="mini" id="hide-all" type="button" title="Hide every section from the canvas" aria-label="Hide every section">${icon('eyeOff')}</button>
    </div>
  </div>
  <p class="no-match" id="no-match" hidden>No design matches the search.</p>
  <nav class="list" id="list" aria-label="Designs by section"></nav>
  <p class="sidebar-hint">Drag or scroll to move, <kbd>Ctrl</kbd> + scroll or pinch to zoom, double-click a design to fit it, and click in the one selected to pick an element. <kbd>?</kbd> lists the shortcuts.</p>
</aside>
<main class="viewport" id="viewport" tabindex="-1" aria-label="Canvas">
  <div class="world" id="world"></div>
  <div class="overlay" id="overlay" aria-hidden="true">
    <div class="labels" id="labels"></div>
    <div class="outline outline--hover" id="hover" hidden></div>
    <div class="outline outline--selected" id="selection" hidden></div>
    <div class="size" id="size" hidden></div>
    <div class="outline outline--picked" id="picked" hidden></div>
    <div class="picked-name" id="picked-name" hidden></div>
  </div>
  <div class="actions" id="actions" role="toolbar" aria-label="The design" hidden>
    <button class="mini" id="copy-image" type="button" title="Copy as an image (C)" aria-label="Copy as an image">${icon('copy')}</button>
    <button class="mini" id="save-image" type="button" title="Save as an image (S); Shift + click: choose the folder" aria-label="Save as an image">${icon('save')}</button>
  </div>
  <div class="toolbar" role="toolbar" aria-label="View">
    <button class="tool" id="toggle-list" type="button" title="Show or hide the list (\\)" aria-label="Show or hide the list" aria-pressed="true">${icon('list')}</button>
    <span class="sep" aria-hidden="true"></span>
    <button class="tool" id="sizes" type="button" popovertarget="sizes-menu" title="Sizes to show" hidden>${icon('sizes')}<span class="tool-label">Sizes</span></button>
    <div class="menu" id="sizes-menu" popover role="group" aria-label="Sizes to show"></div>
    <button class="tool" id="themes" type="button" popovertarget="themes-menu" title="Themes to show" hidden>${icon('themes')}<span class="tool-label">Themes</span></button>
    <div class="menu" id="themes-menu" popover role="group" aria-label="Themes to show"></div>
    <span class="sep sep--filters" aria-hidden="true"></span>
    <button class="tool" id="zoom-out" type="button" title="Zoom out (−)" aria-label="Zoom out">${icon('minus')}</button>
    <button class="tool zoom" id="zoom" type="button" title="Actual size (Shift + 0)" aria-label="Actual size">100%</button>
    <button class="tool" id="zoom-in" type="button" title="Zoom in (+)" aria-label="Zoom in">${icon('plus')}</button>
    <span class="sep" aria-hidden="true"></span>
    <button class="tool" id="fit-all" type="button" title="Fit everything (Shift + 1)" aria-label="Fit everything">${icon('fit')}</button>
    <a class="tool" id="open" target="_blank" rel="noopener" title="Open the design selected on its own (Enter)" aria-disabled="true">${icon('open')}<span>Open</span></a>
    <button class="tool" id="reload" type="button" title="Reload the designs (R)" aria-label="Reload the designs">${icon('reload')}</button>
    <span class="pictures-note" id="pictures-note" role="status" title="Pictures of the designs, made out of sight to show them zoomed out" hidden></span>
    <button class="tool" id="help-toggle" type="button" title="Shortcuts (?)" aria-label="Shortcuts" aria-expanded="false" aria-controls="help">${icon('help')}</button>
  </div>
  <section class="help" id="help" aria-label="Shortcuts" hidden>
    <h2>Shortcuts</h2>
    <dl>
${SHORTCUTS.map(([keys, does]) => `      <div><dt>${keys}</dt><dd>${does}</dd></div>`).join('\n')}
    </dl>
  </section>
  <div class="toast" id="toast" role="status"></div>
  <div class="empty" id="empty" hidden>
    <p id="empty-text"></p>
    <button class="empty-show" id="empty-show" type="button">Show every section</button>
  </div>
  <div class="notice" id="notice" role="alert" hidden></div>
</main>
</div>
</body>
</html>
`
}

/**
 * The page the browser out of sight opens, at `?maker=<n>&engine=<chromium|firefox>`: it asks the
 * server for designs to picture, one after the other, for as long as it runs.
 */
export function makerHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Melzin (out of sight)</title>
<link rel="icon" href="data:,">
<script type="module" src="${ASSETS_PATH}maker.js"></script>
</head>
<body style="margin: 0; background: #FFFFFF"></body>
</html>
`
}
