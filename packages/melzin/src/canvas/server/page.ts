// The canvas's page, which the client (client/canvas.ts) fills: with the page's view (ui/Canvas.svelte),
// and the board's designs on its stage. The page a design opens on by itself, which its client fills
// the same way (client/opened.ts, ui/Opened.svelte). And the page the browser out of sight makes
// pictures in (client/maker.ts).

import { ASSETS_PATH } from '../paths.ts'

/** Melzin's mark: brackets, and a drop of honey, as the list beside the canvas shows it too (ui/DesignList.svelte). */
const MARK = `<defs><linearGradient id="honey" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FDE68A"/><stop offset=".4" stop-color="#FBBF24"/><stop offset=".75" stop-color="#F59E0B"/><stop offset="1" stop-color="#D97706"/></linearGradient></defs><g class="b" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><path d="M36 15.4H30L10 50L30 84.6H36"/><path d="M64 15.4H70L90 50L70 84.6H64"/></g><path d="M50 31C50 31 37 46 37 55A13 13 0 0 0 63 55C63 46 50 31 50 31Z" fill="url(#honey)"/>`

/** The mark as the tab's icon: brackets in cream on a dark tab bar, else in brown. */
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>.b{stroke:#6B3410}@media (prefers-color-scheme:dark){.b{stroke:#FFF3D6}}</style>${MARK}</svg>`

export function canvasHtml(): string {
  return chromeHtml('canvas.js')
}

/** The page a design opens on by itself: its client says which, from the address's hash. */
export function openedHtml(): string {
  return chromeHtml('opened.js')
}

/** A page of Melzin's own, with the canvas's look, that a client fills. */
function chromeHtml(script: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Melzin</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(FAVICON)}">
<link rel="stylesheet" href="${ASSETS_PATH}canvas.css">
<script type="module" src="${ASSETS_PATH}${script}"></script>
</head>
<body></body>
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
