// What every frame of the canvas's views loads first: the canvas's stylesheet, the same file the
// canvas's page loads. The canvas fills the browser's window, so its views fill their frames.

import type { Preview } from 'melzin'
import './src/canvas/client/canvas.css'

export default { parameters: { layout: 'fullscreen' } } satisfies Preview
