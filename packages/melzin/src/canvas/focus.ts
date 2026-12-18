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
// The browser matches :focus, :focus-visible and :focus-within to its own focus alone. So the page's
// own focus marks what has it, and what that's in, with an attribute (data-melzin-focus), and the
// page's stylesheets, and the selectors its scripts ask about, say each of those as itself or that
// attribute (focusSelector): the page shows its focus as in a tab of its own, and what the focus
// opens, as a menu that :focus-within opens. :focus-visible follows Chromium's rule, which ignores
// the events a script sends: it shows unless a real click brought the focus (or brought it before a
// script moved it), but on a field that takes what's typed, or after a key is pressed. On the canvas,
// only the design in use gets real clicks and keys, so the others show it as `melzin check` does.
//
// While the canvas uses a design (its frame says data-focus="tab"), its page has the tab's focus, as
// any page does, so its fields take what's typed: the page's own focus goes to the browser's as the
// frame starts saying so, and comes back from it, where it was, as the frame stops.

/** Gives the page its own focus, as a script's text, for the top of a page's <head>. */
export function focusScript(): string {
  return `(${ownFocus.toString()})(${focusSelector.toString()});`
}

/**
 * A selector that matches the page's own focus as the browser's: each :focus, :focus-visible and
 * :focus-within in it as itself, or as the attribute the page's own focus puts on what has it and on
 * what it's in, with the same specificity. Escaped colons, strings and attribute selectors are left
 * as they are. It runs in the page too, from its text alone: it can't use anything outside its body.
 */
export function focusSelector(selector: string): string {
  const tokens: Record<string, string> = { focus: 'focus', 'focus-visible': 'visible', 'focus-within': 'within' }
  let out = ''
  let quote = ''
  let brackets = 0
  for (let i = 0; i < selector.length; ) {
    const c = selector[i]!
    if (c === '\\') {
      // An escape: up to six hex digits and a space, or a character
      const escaped = /^(?:[0-9a-f]{1,6}[ \t\r\n\f]?|[\s\S])/i.exec(selector.slice(i + 1))?.[0] ?? ''
      out += c + escaped
      i += 1 + escaped.length
      continue
    }
    if (quote !== '') {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '[') {
      brackets++
    } else if (c === ']') {
      brackets = Math.max(0, brackets - 1)
    } else if (c === ':' && brackets === 0 && selector[i + 1] !== ':' && selector[i - 1] !== ':') {
      const name = /^focus(?:-visible|-within)?(?![\w\\\u0080-\uFFFF-])/i.exec(selector.slice(i + 1))?.[0]
      if (name !== undefined) {
        const pseudo = name.toLowerCase()
        out += `:is(:${pseudo}, [data-melzin-focus~="${tokens[pseudo]}"])`
        i += 1 + name.length
        continue
      }
    }
    out += c
    i++
  }
  return out
}

// Runs in the page, from its text alone: it can't use anything from this module.
function ownFocus(withOwnFocus: (selector: string) => string): void {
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

  // What has the page's focus wears `focus`, `visible` too when it shows as the keyboard's, and `within`,
  // as does what it's in, through shadow roots: what focusSelector's selectors match.
  const MARK = 'data-melzin-focus'

  // The page's stylesheets match its own focus from the first time it goes somewhere, as most pages on
  // the canvas never have it: each rule whose selector has :focus, :focus-visible or :focus-within in it
  // says them as focusSelector does, once, and so do those that come later. A <style> whose text
  // changes, as Vite's does on a save, has a new stylesheet; one with more rules is looked at again, and
  // what its @imports load, once they have.
  const done = new WeakSet<CSSRule>()
  const counted = new WeakMap<CSSStyleSheet, number>()
  const rules = (list: CSSRuleList) => {
    for (const rule of Array.from(list) as (CSSRule & { selectorText?: string; styleSheet?: CSSStyleSheet | null; cssRules?: CSSRuleList })[]) {
      if (rule.selectorText !== undefined && !done.has(rule) && /:focus/i.test(rule.selectorText)) {
        done.add(rule)
        rule.selectorText = withOwnFocus(rule.selectorText) // one the browser won't take stays as it was
      }
      if (rule.styleSheet) sheet(rule.styleSheet) // an @import's
      if (rule.cssRules !== undefined) rules(rule.cssRules) // @media, @supports, @layer, nesting…
    }
  }
  const sheet = (each: CSSStyleSheet) => {
    try {
      const list = each.cssRules
      if (counted.get(each) !== list.length) {
        counted.set(each, list.length)
        rules(list)
        return
      }
      // Its @imports, which come first, but for @layer's list of names
      for (let i = 0; i < list.length; i++) {
        const rule = list[i] as CSSRule & { styleSheet?: CSSStyleSheet | null }
        if ('styleSheet' in rule) {
          if (rule.styleSheet) sheet(rule.styleSheet)
        } else if (!('nameList' in rule)) {
          break
        }
      }
    } catch {
      // Another site's, which the page can use but not read
    }
  }
  /** The stylesheets of the document, or of a shadow root, and those a script made for it. */
  const sheetsOf = (root: Document | ShadowRoot) => {
    for (const each of Array.from(root.styleSheets)) sheet(each)
    for (const each of root.adoptedStyleSheets ?? []) sheet(each)
  }
  const restyle = new MutationObserver((records) => {
    sheetsOf(document)
    for (const root of new Set(records.map((record) => record.target.getRootNode()))) if (root instanceof ShadowRoot) sheetsOf(root)
  })
  // A <link>'s stylesheet, and a <style>'s @imports, once they're there
  const loaded = (event: Event) => event.target instanceof Element && sheetsOf(event.target.getRootNode() as Document | ShadowRoot)
  const watch = (root: Document | ShadowRoot) => {
    restyle.observe(root, { childList: true, subtree: true, characterData: true })
    root.addEventListener('load', loaded, true)
    sheetsOf(root)
  }
  // The shadow roots made before, which the page may not be able to find: a closed one
  const shadows: WeakRef<ShadowRoot>[] = []
  let started = false
  const start = () => {
    started = true
    // The browser's own ring, which its stylesheet gives what matches :focus-visible, in a layer that
    // comes before the page's stylesheets: any rule of the page's, layered or not, wins, as over the
    // browser's own.
    const ring = document.createElement('style')
    ring.textContent = `@layer melzin-focus { :where([${MARK}~="visible"]) { outline: auto 1px; outline-color: -webkit-focus-ring-color; } }`
    ;(document.head ?? document.documentElement).prepend(ring)
    watch(document)
    for (const made of shadows.splice(0)) {
      const root = made.deref()
      if (root !== undefined) watch(root)
    }
  }
  const attachShadow = Element.prototype.attachShadow
  Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
    const root = attachShadow.call(this, init)
    if (started) watch(root)
    else shadows.push(new WeakRef(root))
    return root
  }
  document.addEventListener('DOMContentLoaded', () => started && sheetsOf(document))

  /** Whether a real click brought the focus last, rather than a key: then only a field that's typed in shows it as the keyboard's. */
  let clicked = false
  /** Whether what has the page's focus shows it as the keyboard's (:focus-visible). */
  let visible = false
  /** An element typed in, which shows the focus as the keyboard's however it came, as in Chromium. */
  const typed = (el: Element) =>
    (el as HTMLElement).isContentEditable ||
    el.localName === 'textarea' ||
    el.localName === 'select' ||
    (el.localName === 'input' && !/^(?:button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i.test((el as HTMLInputElement).type))
  let marked = new Map<Element, string>()
  /**
   * Puts the marks where the page's focus is now, and takes them from where it was. Where it is, even
   * if it can't have it there now: a menu that :focus-within shows, which the focus moves into, would
   * otherwise hide what it moves to.
   */
  const mark = () => {
    const now = new Map<Element, string>()
    const at = own() ? focused : null
    if (at !== null && !started) start()
    if (at !== null) now.set(at, visible ? 'focus visible within' : 'focus within')
    for (let node: Node | null = at?.parentNode ?? null; node !== null; node = node.parentNode ?? (node as Partial<ShadowRoot>).host ?? null) {
      if (node instanceof Element) now.set(node, 'within')
    }
    for (const el of marked.keys()) if (!now.has(el)) el.removeAttribute(MARK)
    for (const [el, value] of now) if (el.getAttribute(MARK) !== value) el.setAttribute(MARK, value)
    marked = now
  }
  const tell = (type: string, target: Element, relatedTarget: Element | null) => {
    // A page out of sight isn't told by its browser, so user-event tells it itself
    if (document.hidden) return
    target.dispatchEvent(new FocusEvent(type, { relatedTarget, bubbles: type === 'focusin' || type === 'focusout', composed: true, view: window }))
  }
  /**
   * Moves the page's focus to `to`, from what has it (or had it, as the browser moves it from what it
   * just hid). `shows`: whether it shows as the keyboard's, as focus() can say (`focusVisible`).
   */
  const move = (to: Element | null, from = active(), shows?: boolean) => {
    if (from === to) return
    // The browser's focus, if it was lent to it (below), goes too
    if (focused !== null) browsersFor(focused).blur.call(focused as HTMLElement & SVGElement)
    focused = null
    // Each listener sees the marks where the focus is as it hears of it
    mark()
    if (from !== null) {
      tell('blur', from, to)
      tell('focusout', from, active() === null ? to : null)
    }
    if (to === null || active() !== null) return // a listener moved it elsewhere
    focused = to
    visible = shows ?? (typed(to) || !clicked)
    mark()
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
      move(this, undefined, options?.focusVisible)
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
    mark()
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
      mark()
      tabs = lent
      if (lent !== null) browsersFor(lent).focus.call(lent as HTMLElement & SVGElement, { preventScroll: true })
      return
    }
    // The page's own focus stays where the tab's was, without a word: the page saw no blur
    const kept = browsersFocus() ?? tabs
    tabs = null
    focused = kept !== null && kept.isConnected && able(kept) ? kept : null
    visible = focused !== null && (typed(focused) || !clicked)
    mark()
  }).observe(frame, { attributes: true, attributeFilter: ['data-focus'] })

  // How the focus came, as Chromium tells: by a real click, or a real key, but one with Control, Alt
  // or Meta, which a shortcut takes. A key pressed shows the focus as the keyboard's where it is. Only
  // a design in use gets them on the canvas, and its page has the tab's focus then.
  const clicks = (event: Event) => event.isTrusted && (clicked = true)
  addEventListener('pointerdown', clicks, true)
  addEventListener('mousedown', clicks, true)
  addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (!event.isTrusted || event.ctrlKey || event.altKey || event.metaKey) return
      clicked = false
      visible = true
      mark()
    },
    true,
  )

  // And so do the selectors the page's scripts ask about
  const asked = (args: unknown[]) => {
    if (own() && typeof args[0] === 'string' && /:focus/i.test(args[0])) args[0] = withOwnFocus(args[0])
    return args
  }
  for (const prototype of [Element.prototype, Document.prototype, DocumentFragment.prototype] as unknown as Record<string, unknown>[]) {
    for (const name of ['matches', 'webkitMatchesSelector', 'closest', 'querySelector', 'querySelectorAll']) {
      const browsers = Object.getOwnPropertyDescriptor(prototype, name)?.value as ((...args: unknown[]) => unknown) | undefined
      if (typeof browsers !== 'function') continue
      prototype[name] = function (this: unknown, ...args: unknown[]) {
        return browsers.apply(this, asked(args))
      }
    }
  }
}
