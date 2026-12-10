// The canvas's page, which the client (client/canvas.ts) fills with the board's designs, and the page
// the browser out of sight makes pictures in (client/maker.ts).

import { ASSETS_PATH } from '../paths.ts'

/** Melzin's mark: brackets, and a drop of honey, as the list beside the canvas shows it too (ui/DesignList.svelte). */
const MARK = `<defs><linearGradient id="honey" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FDE68A"/><stop offset=".4" stop-color="#FBBF24"/><stop offset=".75" stop-color="#F59E0B"/><stop offset="1" stop-color="#D97706"/></linearGradient></defs><g class="b" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><path d="M36 15.4H30L10 50L30 84.6H36"/><path d="M64 15.4H70L90 50L70 84.6H64"/></g><path d="M50 31C50 31 37 46 37 55A13 13 0 0 0 63 55C63 46 50 31 50 31Z" fill="url(#honey)"/>`

/** The mark as the tab's icon: brackets in cream on a dark tab bar, else in brown. */
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>.b{stroke:#6B3410}@media (prefers-color-scheme:dark){.b{stroke:#FFF3D6}}</style>${MARK}</svg>`

const ICONS = {
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  save: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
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
<div class="app" id="app">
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
