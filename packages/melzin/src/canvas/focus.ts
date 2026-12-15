// A focus of its own for a page that shares its tab with others. A tab has one focus for all its
// frames: stories typing at the same time took it from each other, so each lost some of its text, and
// from the person at the canvas, whose keys went to a design.
//
// So in a frame that says so (data-focus="own": the canvas's, and those Firefox draws a few at once
// out of sight), a page's scripts leave the tab's focus alone. focus() and blur() move one the page
// keeps, with the events a browser sends, and document.activeElement says what has it.
//
// The browser still moves the tab's focus by itself: to a field with autofocus, into a dialog that
// opens, back to what opened it as it closes. Since the page's scripts never move it, whatever has it
// got it from the browser: the page's own focus goes there, and the tab's back to the canvas
// (client/keys.ts keeps what had it there). In a tab that isn't in use, as beside an editor, the
// browser moves it without a word: the page's own follows as soon as the page asks where it is or
// moves it, and as a dialog or a popover opens or closes.
//
// :focus, :focus-visible and :focus-within are the browser's to match, so such a page doesn't show
// its styles for them, nor what they show, as a menu that :focus-within opens.
//
// While the canvas uses a design (its frame says data-focus="tab"), its page has the tab's focus, as
// any page does, so its fields take what's typed: the page's own focus goes to the browser's as the
// frame starts saying so, and comes back from it, where it was, as the frame stops.

/** Gives the page its own focus, as a script's text, for the top of a page's <head>. */
export function focusScript(): string {
  return `(${ownFocus.toString()})();`
}

// Runs in the page, from its text alone: it can't use anything from this module.
function ownFocus(): void {
  // null in another site's frame, as in no frame
  const frame = window.frameElement as HTMLElement | null
  if (frame === null || (frame.dataset.focus !== 'own' && frame.dataset.focus !== 'tab')) return
  /** Whether the page keeps a focus of its own now: not while its design is in use. */
  const own = () => frame.dataset.focus !== 'tab'

  const TAKES_FOCUS = 'a[href], area[href], button, details > summary, dialog, iframe, input, select, textarea, [contenteditable]:not([contenteditable="false"]), [tabindex]'
  let focused: Element | null = null
  /** Hidden, disabled or inert, an element can't take the focus, and loses it. */
  const able = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && !el.matches(':disabled, [inert], [inert] *')
  const active = () => (focused !== null && able(focused) ? focused : null)

  // The browser's own, kept before the page's replace them
  const browsers = {
    html: { focus: HTMLElement.prototype.focus, blur: HTMLElement.prototype.blur },
    svg: { focus: SVGElement.prototype.focus, blur: SVGElement.prototype.blur },
    activeIn: {
      document: Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement')!.get as (this: Document) => Element | null,
      shadow: Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'activeElement')!.get as (this: ShadowRoot) => Element | null,
    },
  }
  const browsersFor = (el: Element) => (el instanceof SVGElement ? browsers.svg : browsers.html)
  /** What has the browser's focus in this page, in a shadow root too, if anything does. */
  const browsersFocus = () => {
    let el = browsers.activeIn.document.call(document)
    while (el?.shadowRoot) {
      const inside = browsers.activeIn.shadow.call(el.shadowRoot)
      if (inside === null) break
      el = inside
    }
    return el === document.body ? null : el
  }

  const tell = (type: string, target: Element, relatedTarget: Element | null) => {
    // A page out of sight isn't told by its browser, so user-event tells it itself
    if (document.hidden) return
    target.dispatchEvent(new FocusEvent(type, { relatedTarget, bubbles: type === 'focusin' || type === 'focusout', composed: true, view: window }))
  }
  /** Moves the page's focus to `to`, from what has it (or had it, as the browser moves it from what it just hid). */
  const move = (to: Element | null, from = active()) => {
    if (from === to) return
    // The browser's focus, if it was lent to it (below), goes too
    if (focused !== null) browsersFor(focused).blur.call(focused as HTMLElement & SVGElement)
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

  /** Where the browser put its focus, the page's own goes, and the browser's is let go. */
  const follow = () => {
    const to = browsersFocus()
    if (to === null || to === focused) return
    browsersFor(to).blur.call(to as HTMLElement & SVGElement)
    // From what had it, even as a dialog that closed hides it
    move(to, focused)
  }

  for (const { prototype } of [HTMLElement, SVGElement]) {
    prototype.focus = function (this: (HTMLElement | SVGElement) & { scrollIntoViewIfNeeded?(): void }, options?: FocusOptions) {
      if (!own()) return browsersFor(this).focus.call(this as HTMLElement & SVGElement, options)
      follow()
      // A shadow root that delegates the focus passes it on to the first of its elements that can take it
      const delegate = this.shadowRoot?.delegatesFocus ? [...this.shadowRoot.querySelectorAll<HTMLElement>(TAKES_FOCUS)].find(able) : undefined
      if (delegate !== undefined) return delegate.focus(options)
      if (!this.matches(TAKES_FOCUS) || !able(this)) return
      move(this)
      // Text that's written in gets the caret, at its start, unless it has it already
      const selection = getSelection()
      if (active() === this && (this as HTMLElement).isContentEditable && !this.contains(selection?.anchorNode ?? null)) selection?.collapse(this.firstChild ?? this, 0)
      if (options?.preventScroll === true) return
      if (this.scrollIntoViewIfNeeded !== undefined) this.scrollIntoViewIfNeeded() // what Chromium's focus() does
      else this.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    prototype.blur = function (this: HTMLElement | SVGElement) {
      if (!own()) return browsersFor(this).blur.call(this as HTMLElement & SVGElement)
      follow()
      if (active() === this) move(null)
    }
  }

  // Outside a shadow root, what has the focus in it is its host
  const activeIn = (root: Node) => {
    follow()
    let el = active()
    while (el !== null && el.getRootNode() !== root) el = (el.getRootNode() as Partial<ShadowRoot>).host ?? null
    return el
  }
  Object.defineProperty(document, 'activeElement', {
    configurable: true,
    get: () => (own() ? (activeIn(document) ?? document.body) : browsers.activeIn.document.call(document)),
  })
  Object.defineProperty(ShadowRoot.prototype, 'activeElement', {
    configurable: true,
    get(this: ShadowRoot) {
      return own() ? activeIn(this) : browsers.activeIn.shadow.call(this)
    },
  })
  const hasFocus = Document.prototype.hasFocus
  document.hasFocus = () => (own() ? true : hasFocus.call(document))

  // A dialog or a popover that opens notes what has the browser's focus, to give it back as it
  // closes: so the browser's goes where the page's is first, and the page's then follows where the
  // browser moves it, before another page can take it.
  addEventListener(
    'beforetoggle',
    () => {
      if (!own()) return
      follow()
      const lent = active()
      if (lent !== null) browsersFor(lent).focus.call(lent as HTMLElement & SVGElement, { preventScroll: true })
      queueMicrotask(follow)
    },
    true,
  )

  // What has the focus loses it for good once it can't have it, or is taken out, as in a browser
  new MutationObserver((records) => {
    const lost = focused
    if (lost === null) return
    const removed = records.some((record) => [...record.removedNodes].some((node) => node.contains(lost)))
    if (!removed && able(lost)) return
    focused = null
    // Firefox doesn't say when it's taken out (and has no scrollIntoViewIfNeeded, which Chromium has)
    if (removed && !('scrollIntoViewIfNeeded' in lost)) return
    tell('blur', lost, null)
    tell('focusout', lost, null)
  }).observe(document, { subtree: true, childList: true, attributes: true })

  // The tab's focus goes back to the canvas, however the browser brought it here, but to a design in use
  addEventListener(
    'focus',
    (event) => {
      if (!event.isTrusted || !own()) return
      follow()
      setTimeout(() => own() && parent.focus())
    },
    true,
  )
  // The page hears of its own focus only, not of the tab's coming and going; in use, of the tab's
  for (const type of ['focus', 'focusin', 'blur', 'focusout']) {
    addEventListener(type, (event) => event.isTrusted && own() && event.stopImmediatePropagation(), true)
  }

  // In use, what has the tab's focus in the page, for its own focus to stay there once the use stops
  let tabs: Element | null = null
  addEventListener('focusin', (event) => event.isTrusted && !own() && (tabs = browsersFocus()), true)
  // The frame starts or stops saying the design is in use
  let owned = own()
  new MutationObserver(() => {
    if (own() === owned) return
    owned = own()
    if (!owned) {
      // The tab's focus goes where the page's is, if it's anywhere
      follow()
      const lent = active()
      focused = null
      tabs = lent
      if (lent !== null) browsersFor(lent).focus.call(lent as HTMLElement & SVGElement, { preventScroll: true })
      return
    }
    // The page's own focus stays where the tab's was, without a word: the page saw no blur
    const kept = browsersFocus() ?? tabs
    tabs = null
    focused = kept !== null && kept.isConnected && able(kept) ? kept : null
  }).observe(frame, { attributes: true, attributeFilter: ['data-focus'] })
}
