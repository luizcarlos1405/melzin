// A design as an image, copied or saved: a PNG of its whole page at the screen's density (twice its
// size on a Retina screen), drawn as the canvas draws its pictures (picture.ts). Copying writes to the
// clipboard at once, while the key or the click still allows it, and the image follows once it's
// drawn. Saving writes it in a folder chosen once per project, where the browser lets a page do that
// (Chromium), else downloads it. It never replaces an image there.

import { drawDesign } from './picture.ts'

export interface Png {
  blob: Blob
  /** In device px. */
  width: number
  height: number
}

/** The page in a frame as a PNG, at its size in CSS px. */
export async function pngOf(iframe: HTMLIFrameElement, width: number, height: number): Promise<Png> {
  const scale = Math.min(3, Math.max(1, Math.round(devicePixelRatio || 1)))
  const canvas = await drawDesign(iframe, { width, height, scale })
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  const size = { width: canvas.width, height: canvas.height }
  canvas.width = 0 // its pixels can go
  if (blob === null) throw new Error('the image is too big')
  return { blob, ...size }
}

/** Whether the browser can copy an image. */
export function copiesImages(): boolean {
  return typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function'
}

/** Copies an image, which the clipboard takes at once and waits for; what was copied. */
export async function copyPng(png: Promise<Png>): Promise<Png> {
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png.then((made) => made.blob) })])
  return png
}

/** The file name of a design's image: its id, but for what file systems don't take. */
export function imageName(id: string): string {
  return `${id.replace(/[\p{Cc}\\/:*?"<>|]+/gu, '-')}.png`
}

type Writing = { mode: 'readwrite' }

/** What Chromium has that TypeScript's DOM doesn't. */
interface FolderPicker {
  showDirectoryPicker?(options: { id: string } & Writing): Promise<FileSystemDirectoryHandle>
}
interface Permissions {
  queryPermission(options: Writing): Promise<PermissionState>
  requestPermission(options: Writing): Promise<PermissionState>
}

/** Whether the browser lets the canvas write in a folder; if not, images are downloaded. */
export function savesInFolders(): boolean {
  return typeof (window as FolderPicker).showDirectoryPicker === 'function'
}

/**
 * The folder images go to, kept by `key`: chosen the first time, or when `choose`. On a later visit
 * the browser asks again for leave to write in it, unless it was given for good. A picker cancelled
 * throws an AbortError.
 */
export async function saveFolder(key: string, choose: boolean): Promise<FileSystemDirectoryHandle> {
  const kept: unknown = choose ? null : await folders('readonly', (store) => store.get(key)).catch(() => null)
  if (kept instanceof FileSystemDirectoryHandle) {
    const folder = kept as FileSystemDirectoryHandle & Permissions
    const writing: Writing = { mode: 'readwrite' }
    if ((await folder.queryPermission(writing)) === 'granted' || (await folder.requestPermission(writing)) === 'granted') return folder
    throw new Error(`it's not allowed in ${folder.name} (Shift + S chooses another folder)`)
  }
  const folder = await (window as FolderPicker).showDirectoryPicker!({ id: 'melzin-images', mode: 'readwrite' })
  await folders('readwrite', (store) => store.put(folder, key)).catch(() => {})
  return folder
}

/** Writes an image in a folder as `name`, or name-2.png, name-3.png… when that's taken; the name it took. */
export async function writePng(folder: FileSystemDirectoryHandle, name: string, png: Png): Promise<string> {
  const file = await freeName(folder, name)
  const writable = await (await folder.getFileHandle(file, { create: true })).createWritable()
  await writable.write(png.blob)
  await writable.close()
  return file
}

export function download(blob: Blob, name: string): void {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

/** Kept in IndexedDB: a folder the browser gave access to can't go in localStorage. */
function folders<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('melzin', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('folders')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      let asked: IDBRequest<T>
      try {
        const transaction = db.transaction('folders', mode)
        asked = request(transaction.objectStore('folders')) // throws for what can't be kept
        transaction.oncomplete = () => {
          db.close()
          resolve(asked.result)
        }
        transaction.onerror = transaction.onabort = () => {
          db.close()
          reject(transaction.error)
        }
      } catch (error) {
        db.close()
        reject(error)
      }
    }
  })
}

async function freeName(folder: FileSystemDirectoryHandle, name: string): Promise<string> {
  const stem = name.replace(/\.png$/, '')
  for (let n = 1; n < 1000; n++) {
    const file = n === 1 ? name : `${stem}-${n}.png`
    try {
      await folder.getFileHandle(file)
    } catch (error) {
      const named = error instanceof DOMException ? error.name : ''
      if (named === 'NotFoundError') return file
      if (named !== 'TypeMismatchError') throw error // a folder of that name: the next one
    }
  }
  throw new Error(`${name} and 999 more are taken`)
}
