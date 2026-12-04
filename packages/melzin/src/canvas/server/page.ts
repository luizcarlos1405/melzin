// The canvas's page, which the client (client/canvas.ts) fills with the board's designs, and the page
// the browser out of sight makes pictures in (client/maker.ts).

import { ASSETS_PATH } from '../paths.ts'

/** Melzin's mark: brackets in cream on the canvas's dark, and a drop of honey. */
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>.b{stroke:#6B3410}@media (prefers-color-scheme:dark){.b{stroke:#FFF3D6}}</style><defs><linearGradient id="d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FDE68A"/><stop offset=".4" stop-color="#FBBF24"/><stop offset=".75" stop-color="#F59E0B"/><stop offset="1" stop-color="#D97706"/></linearGradient></defs><g class="b" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><path d="M36 15.4H30L10 50L30 84.6H36"/><path d="M64 15.4H70L90 50L70 84.6H64"/></g><path d="M50 31C50 31 37 46 37 55A13 13 0 0 0 63 55C63 46 50 31 50 31Z" fill="url(#d)"/></svg>`

const ICONS = {
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  sizes: '<path d="M18 8V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h8M10 19v-4M7 19h5"/><rect width="6" height="10" x="16" y="12" rx="2"/>',
  themes: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
}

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
<main class="viewport" id="viewport" tabindex="-1" aria-label="Canvas">
  <div class="world" id="world"></div>
  <div class="overlay" id="overlay" aria-hidden="true">
    <div class="labels" id="labels"></div>
    <div class="outline outline--hover" id="hover" hidden></div>
    <div class="outline outline--selected" id="selection" hidden></div>
    <div class="size" id="size" hidden></div>
  </div>
  <div class="toolbar" role="toolbar" aria-label="View">
    <button class="tool" id="sizes" type="button" popovertarget="sizes-menu" title="Sizes to show" hidden>${icon('sizes')}<span class="tool-label">Sizes</span></button>
    <div class="menu" id="sizes-menu" popover role="group" aria-label="Sizes to show"></div>
    <button class="tool" id="themes" type="button" popovertarget="themes-menu" title="Themes to show" hidden>${icon('themes')}<span class="tool-label">Themes</span></button>
    <div class="menu" id="themes-menu" popover role="group" aria-label="Themes to show"></div>
    <span class="sep sep--filters" aria-hidden="true"></span>
    <button class="tool" id="zoom-out" type="button" title="Zoom out" aria-label="Zoom out">${icon('minus')}</button>
    <button class="tool zoom" id="zoom" type="button" title="Actual size" aria-label="Actual size">100%</button>
    <button class="tool" id="zoom-in" type="button" title="Zoom in" aria-label="Zoom in">${icon('plus')}</button>
    <span class="sep" aria-hidden="true"></span>
    <button class="tool" id="fit-all" type="button" title="Fit everything" aria-label="Fit everything">${icon('fit')}</button>
    <span class="pictures-note" id="pictures-note" role="status" title="Pictures of the designs, made out of sight to show them zoomed out" hidden></span>
  </div>
  <div class="notice" id="notice" role="alert" hidden></div>
</main>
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
