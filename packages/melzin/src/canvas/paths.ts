// Where the canvas's own requests go on Melzin's server, for the server and the client alike.

/** What the canvas shows: its sections and designs. */
export const BOARD_PATH = '/__melzin/board.json'
/** The canvas's scripts and stylesheet. */
export const ASSETS_PATH = '/__melzin/canvas/'
/** What the server tells the canvases, as server-sent events: pictures made, how far they've got. `?tab=<id>` names the canvas's tab. */
export const EVENTS_PATH = '/__melzin/events'
/** What the canvases show (`melzin state`): each tells it, `?tab=<id>`, and a GET answers with the tab used last's. */
export const STATE_PATH = '/__melzin/state'
/** The pictures of the designs: which are kept, which are wanted, and the ones made (see server/makers.ts). */
export const PICTURES_PATH = '/__melzin/pictures'
/** The pictures' images, by name. */
export const IMAGES_PATH = '/__melzin/images/'
/** The page the browser out of sight opens to make pictures: `?maker=0&engine=chromium`. */
export const MAKER_PATH = '/__melzin/maker'
/** The page a design opens on by itself, beside its panel: `#<id>` names it, as on the canvas. */
export const DESIGN_PATH = '/__melzin/design'
