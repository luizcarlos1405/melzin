// The frame's log of what happens in it, on `window.__melzin.events`: the callbacks its view calls
// (client/frame.ts logs those), the links and forms it would follow, the pages a script would take it
// to, and its errors. Each event also goes to the window as a `melzin:event`, for whatever shows the
// frame, such as the canvas's panel.
//
// A frame stays on its story: a link clicked or a form sent is logged instead of followed, and so is
// a script's `location.href = …` or `window.open(…)`, where the browser lets a page stop it (the
// Navigation API). What moves within the page still works: a link to a place on it, `history.pushState`,
// a dialog's form, and whatever the view handles itself, as it does with `event.preventDefault()`.
//
// The server inlines this function's source into every frame, a story's and a plain HTML page's, after
// the frozen clock (determinism.ts) has started `window.__melzin`, so it must not use anything from
// outside its own body.

import type { FrameEvent, FrameState, NewFrameEvent } from './frame-state.ts'

export function installEventLog(global: any): void {
  const frame: FrameState = global.__melzin
  /** The events kept: the oldest go first. */
  const KEPT = 500
  let seq = 0
  frame.record = (event: NewFrameEvent): FrameEvent => {
    const time = Math.round(global.performance.timeOrigin + global.performance.now())
    const { type, ...said } = event
    const logged = { type, seq: ++seq, time, render: frame.render, play: frame.status === 'playing', ...said } as FrameEvent
    frame.events.push(logged)
    if (frame.events.length > KEPT) frame.events.splice(0, frame.events.length - KEPT)
    try {
      global.dispatchEvent(new global.CustomEvent('melzin:event', { detail: logged }))
    } catch {
      // A listener's error is its own
    }
    return logged
  }
  const record = (event: NewFrameEvent, said: string) => {
    frame.record!(event)
    global.console.info(`[melzin] ${said}`)
  }

  const XLINK = 'http://www.w3.org/1999/xlink'
  /** The link a click is on, if any, through open shadow roots too. */
  const linkOf = (event: Event): Element | undefined => {
    for (const target of event.composedPath()) {
      const element = target as Element
      if (element.nodeType !== 1) continue
      if ((element.localName === 'a' || element.localName === 'area') && (element.hasAttribute('href') || element.hasAttributeNS(XLINK, 'href'))) return element
    }
    return undefined
  }
  /** What names an element, in one line: its label, its text, its title, or its picture's alt. */
  const labelOf = (element: Element): string => {
    const text =
      element.getAttribute('aria-label') ||
      (element as HTMLElement).innerText ||
      element.textContent ||
      element.getAttribute('title') ||
      element.querySelector('img[alt]')?.getAttribute('alt') ||
      ''
    const line = text.replace(/\s+/g, ' ').trim()
    return line.length > 80 ? `${line.slice(0, 79)}…` : line
  }
  /** An address without its fragment. */
  const page = (url: string) => url.split('#')[0]
  /** The page's <base target>, which a link or a form without its own target uses. */
  const baseTarget = () => global.document.querySelector('base[target]')?.getAttribute('target') ?? ''

  // In the bubbling phase, on the window, so a view that handles the click itself, as a router does, has
  // called preventDefault() by then.
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented) return
    if (event.type === 'click' ? event.button !== 0 : event.button !== 1) return
    const link = linkOf(event)
    if (link === undefined) return
    const written = link.getAttribute('href') ?? link.getAttributeNS(XLINK, 'href') ?? ''
    let url: URL
    try {
      url = new global.URL(written, global.document.baseURI)
    } catch {
      return // the browser doesn't follow it either
    }
    if (url.protocol === 'javascript:') return
    const target = link.getAttribute('target') ?? baseTarget()
    const elsewhere = (target !== '' && target !== '_self') || event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey || link.hasAttribute('download')
    // A place on this page: the browser scrolls to it, and the frame stays on its story
    if (!elsewhere && url.href.includes('#') && page(url.href) === page(global.location.href)) return
    event.preventDefault()
    record({ type: 'link', url: written, label: labelOf(link), ...(target === '' || target === '_self' ? {} : { target }) }, `link ${written}`)
  }
  global.addEventListener('click', onClick)
  global.addEventListener('auxclick', onClick)

  global.addEventListener('submit', (event: SubmitEvent) => {
    if (event.defaultPrevented) return
    const form = event.composedPath()[0] as HTMLFormElement
    if (form?.localName !== 'form') return
    const submitter = event.submitter as HTMLButtonElement | HTMLInputElement | null
    // The attributes, not the properties: a field named `action` or `method` takes the form's property
    const method = (submitter?.getAttribute('formmethod') ?? form.getAttribute('method') ?? 'get').trim().toLowerCase()
    if (method === 'dialog') return // it closes its dialog, as it does in the page
    event.preventDefault()
    let data: FormData
    try {
      data = new global.FormData(form, submitter)
    } catch {
      data = new global.FormData(form)
    }
    const fields: [string, string][] = []
    for (const [name, value] of data) fields.push([name, typeof value === 'string' ? value : value.name])
    const url = submitter?.getAttribute('formaction') ?? form.getAttribute('action') ?? ''
    const target = submitter?.getAttribute('formtarget') ?? form.getAttribute('target') ?? baseTarget()
    const sent = method === 'post' ? 'POST' : 'GET'
    record({ type: 'form', url, method: sent, fields, ...(target === '' || target === '_self' ? {} : { target }) }, `form ${sent} ${url || '(this page)'}`)
  })

  /** An address from the root on this site, whole on another. */
  const shortUrl = (address: string): string => {
    try {
      const url = new global.URL(address, global.location.href)
      return url.origin === global.location.origin ? `${url.pathname}${url.search}${url.hash}` : url.href
    } catch {
      return address
    }
  }

  // A script's way to another page: stopped where the browser has the Navigation API. A reload, as Vite
  // and the frame do after a save, goes on, and so does a move within the page.
  const navigation = global.navigation
  if (navigation !== undefined && typeof navigation.addEventListener === 'function') {
    navigation.addEventListener('navigate', (event: any) => {
      if (event.defaultPrevented || !event.cancelable || event.hashChange || event.destination.sameDocument) return
      if (event.navigationType !== 'push' && event.navigationType !== 'replace') return
      event.preventDefault()
      const url = shortUrl(event.destination.url)
      if (event.formData === null || event.formData === undefined) {
        record({ type: 'navigation', url }, `navigation ${url}`)
        return
      }
      const fields: [string, string][] = []
      for (const [name, value] of event.formData) fields.push([name, typeof value === 'string' ? value : value.name])
      record({ type: 'form', url, method: 'POST', fields }, `form POST ${url}`)
    })
  }

  // A new window or tab: logged, and none opens, as when the browser blocks a popup
  global.open = function open(address?: string | URL, target?: string): null {
    const url = shortUrl(address === undefined ? '' : String(address))
    const opens = target === undefined || target === '' ? '_blank' : String(target)
    record({ type: 'navigation', url, ...(opens === '_self' ? {} : { target: opens }) }, `navigation ${url}`)
    return null
  }
}
