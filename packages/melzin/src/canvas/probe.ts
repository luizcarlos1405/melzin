// What every page shown in a frame of the canvas runs first, before its own scripts: the server puts
// it at the top of the page's <head>.
//
// For now it only keeps the list of the files the page loads whole (the browser keeps the first 250),
// so that a picture of the page can say which files it's made of.

/** The probe as a script's text, for the top of a page's <head>. */
export function probeScript(): string {
  return `(${probe.toString()})();`
}

/** The probe as a <script> tag. */
export function probeTag(): string {
  return `<script>${probeScript()}</script>`
}

/** Puts the probe at the top of a page: just after <head>, else <html>, else <!doctype>, else first. */
export function withProbe(page: string): string {
  const tag = probeTag()
  for (const pattern of [/<head\b[^>]*>/i, /<html\b[^>]*>/i, /<!doctype\b[^>]*>/i]) {
    const match = pattern.exec(page)
    if (match !== null) {
      const at = match.index + match[0].length
      return page.slice(0, at) + tag + page.slice(at)
    }
  }
  return tag + page
}

// Runs in the page, from its text alone: it can't use anything from this module.
function probe(): void {
  try {
    performance.setResourceTimingBufferSize(100_000)
  } catch {
    // An older browser: the first 250
  }
}
