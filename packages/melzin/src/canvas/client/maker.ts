// Pictures made out of sight. The browser the server opens (server/makers.ts) runs this page at
// /__melzin/maker?maker=<n>&browser=<n>&engine=<chromium|firefox>, which asks the server for a design
// to picture, then the next, for as long as it runs. Each design loads afresh in a frame of its size
// (open.ts), in its own system mode, else the one the canvas shows, and in Chromium with the canvas's
// scrollbars, which the server gives the tab; once it has settled, Chromium's tab is shot by the
// server (the frame is at its top left, the only thing in it), and Firefox draws it as the canvas
// would (picture.ts), reading each file once for all its pictures until files are saved. The picture
// is sent if its page is still there by then; else the design is opened again.

import { startHeightOf } from '../core/fit.ts'
import type { Design } from '../core/types.ts'
import { PICTURES_PATH } from '../paths.ts'
import { base64, filesOf, hiddenBox, openDesign, shownBox } from './open.ts'
import { drawDesign, forgetFiles } from './picture.ts'

/** Firefox: pictures drawn at once in its one page. */
const AT_ONCE = 3
const RETRY_MS = 2000

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

interface Job {
  id: string
  design: Design
  scheme: 'light' | 'dark'
  scale: number
  /** How many times files have changed: when it's another number, the pictures read them afresh. */
  saves: number
}

/** The files the pictures share are of this many changes. */
let read = 0

type Engine = 'chromium' | 'firefox'

/** Makes pictures for as long as the page runs: `maker`, which one it is; `engine`, its browser's. */
function makePictures(maker: number, engine: Engine): void {
  const loops = engine === 'firefox' ? AT_ONCE : 1 // a Chromium tab is shot whole: one design at a time
  for (let index = 0; index < loops; index++) void makeNext(maker, engine)
}

async function makeNext(maker: number, engine: Engine): Promise<void> {
  for (;;) {
    let job: Job | null = null
    try {
      const response = await fetch(`${PICTURES_PATH}/next${location.search}`, { method: 'POST' }) // as which maker, of which browser
      if (response.status === 200) job = (await response.json()) as Job
      else if (response.status !== 204) await wait(RETRY_MS)
    } catch {
      await wait(RETRY_MS) // the server is gone, or busy
    }
    if (job === null) continue
    if (job.saves !== read) {
      read = job.saves
      forgetFiles()
    }
    await make(job, maker, engine)
  }
}

async function post(url: string, body: unknown): Promise<Response> {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? `HTTP ${response.status}`)
  return response
}

async function make(job: Job, maker: number, engine: Engine): Promise<void> {
  const { design } = job
  const box = engine === 'firefox' ? hiddenBox() : shownBox()
  try {
    const picture = await openDesign(
      { url: design.url, width: design.width, height: design.height, frameHeight: startHeightOf(design), buildHeight: design.buildHeight },
      box,
      // Chromium has its server answer the page's dialogs (server/browser.ts)
      { grow: true, scheme: design.scheme ?? job.scheme, ownFocus: engine === 'firefox', noDialogs: engine === 'firefox' },
      async ({ frame, win }) => {
        const height = Number.parseFloat(frame.style.height)
        const report = { job: job.id, width: design.width, height, files: filesOf(win) }
        if (engine === 'chromium') {
          const shot = (await (await post(`${PICTURES_PATH}?shoot&maker=${maker}`, report)).json()) as { type: string; image: string }
          return { ...report, ...shot }
        }
        const canvas = await drawDesign(frame, { width: design.width, height, scale: job.scale })
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
        canvas.width = 0 // its pixels can go
        if (blob === null) throw new Error('no picture')
        return { ...report, type: blob.type, image: await base64(blob) }
      },
    )
    await post(PICTURES_PATH, picture)
  } catch (error) {
    await post(PICTURES_PATH, { job: job.id, failed: error instanceof Error ? error.message : String(error) }).catch(() => {})
  } finally {
    box.remove()
  }
}

const params = new URLSearchParams(location.search)
makePictures(Number(params.get('maker')) || 0, params.get('engine') === 'firefox' ? 'firefox' : 'chromium')
