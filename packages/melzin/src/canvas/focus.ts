// A focus of its own for a page that shares its tab with others. A tab has one focus for all its
// frames: stories typing at the same time took it from each other, so each lost some of its text, and
// from the person at the canvas, whose keys went to a design.
//
// So in a frame that says so (data-focus="own": the canvas's, and those Firefox draws a few at once
// out of sight), a page's scripts leave the tab's focus alone. focus() and blur() move one the page
// keeps, with the events a browser sends, and document.activeElement says what has it. The browser can
// still move the tab's into a frame by itself, as into a dialog that opens: the canvas takes it back,
// and moves the page's own there instead (client/keys.ts).
//
// :focus is the browser's to match, so such a page doesn't show its styles for it.

/** Gives the page its own focus, as a script's text, for the top of a page's <head>. */
export function focusScript(): string {
  return `(${ownFocus.toString()})();`
}

// Runs in the page, from its text alone: it can't use anything from this module.
function ownFocus(): void {
  try {
    if ((window.frameElement as HTMLElement | null)?.dataset.focus !== 'own') return
  } catch {
    return // Another site's frame
  }

  const TAKES_FOCUS = 'a[href], area[href], button, details > summary, dialog, iframe, input, select, textarea, [contenteditable]:not([contenteditable="false"]), [tabindex]'
  let focused: Element | null = null
  /** Hidden, disabled or inert, an element can't take the focus, and loses it. */
  const able = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && !el.matches(':disabled, [inert], [inert] *')
  const active = () => (focused !== null && able(focused) ? focused : null)

  const tell = (type: string, target: Element, relatedTarget: Element | null) => {
    // A page out of sight isn't told by its browser, so user-event tells it itself
    if (document.hidden) return
    target.dispatchEvent(new FocusEvent(type, { relatedTarget, bubbles: type === 'focusin' || type === 'focusout', composed: true, view: window }))
  }
  const move = (to: Element | null) => {
    const from = active()
    if (from === to) return
    focused = null
    if (from !== null) {
      tell('blur', from, to)
      tell('focusout', from, active() === null ? to : null)
    }
    if (to === null || active() !== null) return // a listener moved it elsewhere
    focused = to
    tell('focus', to, from)
    if (active() === to) tell('focusin', to, from)
  }

  for (const { prototype } of [HTMLElement, SVGElement]) {
    prototype.focus = function (this: (HTMLElement | SVGElement) & { scrollIntoViewIfNeeded?(): void }, options?: FocusOptions) {
      if (!this.matches(TAKES_FOCUS) || !able(this)) return
      move(this)
      if (options?.preventScroll === true) return
      if (this.scrollIntoViewIfNeeded !== undefined) this.scrollIntoViewIfNeeded() // what Chromium's focus() does
      else this.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    prototype.blur = function (this: HTMLElement | SVGElement) {
      if (active() === this) move(null)
    }
  }

  // Outside a shadow root, what has the focus in it is its host
  const activeIn = (root: Node) => {
    let el = active()
    while (el !== null && el.getRootNode() !== root) el = (el.getRootNode() as Partial<ShadowRoot>).host ?? null
    return el
  }
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => activeIn(document) ?? document.body })
  Object.defineProperty(ShadowRoot.prototype, 'activeElement', {
    configurable: true,
    get(this: ShadowRoot) {
      return activeIn(this)
    },
  })
  document.hasFocus = () => true

  // The page hears of its own focus only, not of the tab's coming and going
  for (const type of ['focus', 'focusin', 'blur', 'focusout']) {
    addEventListener(type, (event) => event.isTrusted && event.stopImmediatePropagation(), true)
  }
}
