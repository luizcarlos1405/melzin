// What the canvas shows. A design is a page at an address, with a size, maybe a theme, and a name, in
// a section. Sources make designs (Melzin's stories, htmlboard's HTML files); the canvas knows nothing
// else about them, and to it a frame is just an address.

/** A page on the canvas. */
export interface Design {
  /** Unique on the board, and the same across reloads: deep links use it. */
  id: string
  /** The page's address, on the canvas's own origin, so the canvas can measure and draw it. */
  url: string
  /** What the canvas calls it, above its frame. */
  name: string
  /**
   * What Melzin's commands call it, as an AI agent names it to them: a story as
   * `src/Poll.stories.ts:AsDesigned`, an HTML design as its file. Ctrl + C copies it (pick.ts).
   */
  ref?: string
  /** The id of the section it's in. */
  section: string
  /** The width of its frame: its page's viewport, in CSS px. */
  width: number
  /** The height of its frame. Without one, the frame is as tall as its page. */
  height?: number
  /** How tall a frame without a height starts, until its page is measured. Default: 800. */
  startHeight?: number
  /**
   * How tall the window of a frame without a height is while its page builds itself, when that's
   * taller than it starts: a story renders and plays in a window as tall as its size, so what it opens
   * goes where it would on a screen that size. Its frame then fits its page (fit.ts).
   */
  buildHeight?: number
  /**
   * Its row in its section, an id from the section's `rows`. Rows go top to bottom; a section
   * without rows has one, and its designs go left to right in the order they come.
   */
  row?: string
  /**
   * Its column: designs of a section with the same column sit at the same place along their rows,
   * so the columns line up, and a column with no design in a row leaves its place empty there.
   * Default: its id, a column of its own.
   */
  column?: string
  /** The name of its size, like `mobile`: the canvas's size filter shows and hides designs by it. */
  size?: string
  /** The name of its theme, like `dark`: the theme filter shows and hides designs by it. */
  theme?: string
  /**
   * The system mode its page is shown in: its frame's color-scheme, which the page's
   * prefers-color-scheme and light-dark() follow. Without one, the system's.
   */
  scheme?: 'light' | 'dark'
  /**
   * Its page takes the changes to its files itself, as Melzin's frames do through Vite's hot reload:
   * the canvas doesn't load it again when they're saved.
   */
  updatesItself?: boolean
  description?: string
}

/** A row of a section's designs, which can have a name of its own. */
export interface Row {
  id: string
  name?: string
}

export interface Section {
  id: string
  /** Its title on the canvas, or '' for none. */
  name: string
  description?: string
  /** Its rows, top to bottom. Without them, its designs make one row. */
  rows?: Row[]
}

/** Everything the canvas shows: the sections in order, and their designs in order. */
export interface Board {
  /** The project's name. */
  title: string
  sections: Section[]
  designs: Design[]
  /** The sizes its designs are at, in order: the size filter lists them. */
  sizes?: NamedSize[]
  /** The themes its designs are in, in order: the theme filter lists them. */
  themes?: string[]
  /**
   * How tall the designs with a buildHeight were last time, by id: the server has it from their
   * pictures, whichever mode and screen they're of. The canvas opens those designs that tall at once.
   * It's only a first guess, which their pages and newer pictures correct. The other designs without a
   * height aren't in it: their pages load in a window as tall as their frames, and one that got shorter
   * since would stay as tall as it was.
   */
  heights?: Readonly<Record<string, number>>
  /**
   * Class names its pages' build makes up, as a RegExp's source, like Svelte's scoping class: they
   * change from build to build, so the selectors the canvas names leave them out.
   */
  generatedClasses?: string
}

export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

export interface Rect extends Point, Size {}

/** A size with a name, like mobile, 390 × 844. */
export interface NamedSize extends Size {
  name: string
}

/**
 * Where the canvas is: a point of the canvas at (cx, cy) shows on the screen at
 * (x + cx * z, y + cy * z).
 */
export interface View {
  x: number
  y: number
  z: number
}
