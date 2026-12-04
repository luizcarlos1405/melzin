// The list beside the canvas, as the core says it (core/list.ts): the board's title and how many
// designs are on the canvas, the search, the buttons for every section, and each section with its
// designs. A click on a design goes to it, on a section's title folds it, and on its eye hides it from
// the canvas, or with Alt shows it alone. It writes only what changed since it last wrote.

import type { List, ListItem, ListSection } from '../core/list.ts'

export interface ListElements {
  title: HTMLElement
  count: HTMLElement
  search: HTMLInputElement
  sectionsBar: HTMLElement
  unfoldAll: HTMLButtonElement
  foldAll: HTMLButtonElement
  showAll: HTMLButtonElement
  hideAll: HTMLButtonElement
  noMatch: HTMLElement
  list: HTMLElement
  /** Over the canvas: why it shows nothing, and the way back. */
  empty: HTMLElement
  emptyText: HTMLElement
  emptyShow: HTMLButtonElement
}

export interface ListEvents {
  go(id: string): void
  fold(ids: readonly string[], folded: boolean): void
  hide(ids: readonly string[], hidden: boolean): void
  solo(id: string): void
  search(text: string): void
  /** The first design the search finds, to go to on Enter. */
  first(): string | null
}

const ICONS = {
  chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.73 5.08a10.74 10.74 0 0 1 11.2 6.57 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-1.44 2.49M14.08 14.16a3 3 0 0 1-4.24-4.24M17.48 17.5a10.75 10.75 0 0 1-15.42-5.15 1 1 0 0 1 0-.7 10.75 10.75 0 0 1 4.45-5.14M2 2l20 20"/></svg>',
}

interface SectionNodes {
  group: HTMLElement
  toggle: HTMLButtonElement
  name: HTMLElement
  tally: HTMLElement
  eye: HTMLButtonElement
  description: HTMLElement
  items: HTMLUListElement
  /** What it last wrote. */
  shown: ListSection | null
}

interface ItemNodes {
  li: HTMLLIElement
  button: HTMLButtonElement
  name: HTMLElement
  size: HTMLElement
  shown: ListItem | null
}

export class ListPanel {
  readonly #elements: ListElements
  readonly #events: ListEvents
  readonly #sections = new Map<string, SectionNodes>()
  readonly #items = new Map<string, ItemNodes>()
  #list: List | null = null

  constructor(elements: ListElements, events: ListEvents) {
    this.#elements = elements
    this.#events = events
    const listed = () => this.#list?.sections.map((section) => section.id) ?? []
    const every = () => this.#list?.all ?? []
    elements.unfoldAll.addEventListener('click', () => events.fold(listed(), false))
    elements.foldAll.addEventListener('click', () => events.fold(listed(), true))
    elements.showAll.addEventListener('click', () => events.hide(every(), false))
    elements.hideAll.addEventListener('click', () => events.hide(every(), true))
    elements.emptyShow.addEventListener('click', () => events.hide(every(), false))
    const { search } = elements
    search.addEventListener('input', () => events.search(search.value))
    search.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (search.value === '') search.blur()
        else {
          search.value = ''
          events.search('')
        }
      } else if (event.key === 'Enter') {
        // The first design it finds on the canvas, else in a hidden section, which then shows
        event.preventDefault()
        const id = events.first()
        if (id !== null) events.go(id)
      }
    })
  }

  render(list: List): void {
    this.#list = list
    const { title, count, sectionsBar, unfoldAll, foldAll, showAll, hideAll, noMatch, empty, emptyText } = this.#elements
    if (title.textContent !== list.title) title.textContent = list.title
    if (count.textContent !== list.count) count.textContent = list.count
    sectionsBar.hidden = !list.grouped
    unfoldAll.disabled = !list.can.unfold
    foldAll.disabled = !list.can.fold
    showAll.disabled = !list.can.show
    hideAll.disabled = !list.can.hide
    noMatch.hidden = !list.noMatch
    empty.hidden = list.empty === null
    if (list.empty !== null && emptyText.textContent !== list.empty) emptyText.textContent = list.empty
    this.#elements.list.classList.toggle('is-grouped', list.grouped)

    const groups: HTMLElement[] = []
    const ids = new Set<string>()
    for (const section of list.sections) {
      const nodes = this.#section(section, list.grouped)
      groups.push(nodes.group)
      const items = section.items.map((item) => {
        ids.add(item.id)
        return this.#item(item).li
      })
      order(nodes.items, items)
    }
    order(this.#elements.list, groups)
    const sections = new Set(list.sections.map((section) => section.id))
    for (const [id, nodes] of this.#sections) {
      if (sections.has(id)) continue
      nodes.group.remove()
      this.#sections.delete(id)
    }
    for (const [id, nodes] of this.#items) {
      if (ids.has(id)) continue
      nodes.li.remove()
      this.#items.delete(id)
    }
  }

  /** Scrolls the list to a design: to its section's title when it's folded. */
  reveal(id: string): void {
    const section = this.#list?.sections.find((each) => each.items.some((item) => item.id === id))
    if (section === undefined) return
    const target = section.folded ? this.#sections.get(section.id)?.toggle : this.#items.get(id)?.button
    target?.scrollIntoView({ block: 'nearest' })
  }

  #section(section: ListSection, grouped: boolean): SectionNodes {
    let nodes = this.#sections.get(section.id)
    if (nodes === undefined) {
      const group = element('section', 'group')
      const head = element('div', 'group-head')
      const toggle = element('button', 'group-toggle')
      toggle.type = 'button'
      toggle.innerHTML = ICONS.chevron
      const name = element('span', 'group-name')
      const tally = element('span', 'group-count')
      toggle.append(name, tally)
      const eye = element('button', 'mini group-eye')
      eye.type = 'button'
      head.append(toggle, eye)
      const description = element('p', 'section-desc')
      const items = element('ul')
      group.append(head, description, items)
      const id = section.id
      toggle.addEventListener('click', () => {
        const shown = this.#sections.get(id)?.shown
        if (shown !== undefined && shown !== null && this.#list?.grouped) this.#events.fold([id], !shown.folded)
      })
      eye.addEventListener('click', (event) => {
        const shown = this.#sections.get(id)?.shown
        if (shown === undefined || shown === null) return
        if (event.altKey) this.#events.solo(id)
        else this.#events.hide([id], !shown.hidden)
      })
      nodes = { group, toggle, name, tally, eye, description, items, shown: null }
      this.#sections.set(id, nodes)
    }
    const last = nodes.shown
    nodes.shown = section
    const title = section.name === '' ? 'Top level' : section.name
    if (last?.name !== section.name) nodes.name.textContent = title
    nodes.tally.textContent = String(section.items.length)
    if (last?.description !== section.description) {
      nodes.description.textContent = section.description ?? ''
      nodes.description.hidden = section.description === undefined
    }
    nodes.group.classList.toggle('is-folded', section.folded)
    nodes.group.classList.toggle('is-hidden', section.hidden)
    nodes.group.classList.toggle('has-selection', section.folded && section.selected)
    nodes.toggle.disabled = !grouped
    nodes.toggle.setAttribute('aria-expanded', String(!section.folded))
    nodes.eye.hidden = !grouped
    if (last?.hidden !== section.hidden || last.name !== section.name) {
      nodes.eye.innerHTML = section.hidden ? ICONS.eyeOff : ICONS.eye
      nodes.eye.title = `${section.hidden ? 'Show on the canvas' : 'Hide from the canvas'} (Alt + click: this section alone)`
      nodes.eye.setAttribute('aria-label', `${section.hidden ? 'Show' : 'Hide'} ${title}`)
    }
    return nodes
  }

  #item(item: ListItem): ItemNodes {
    let nodes = this.#items.get(item.id)
    if (nodes === undefined) {
      const li = element('li')
      const button = element('button', 'item')
      button.type = 'button'
      const name = element('span', 'name')
      const size = element('span', 'dims')
      button.append(name, size)
      li.append(button)
      const id = item.id
      button.addEventListener('click', () => this.#events.go(id))
      nodes = { li, button, name, size, shown: null }
      this.#items.set(id, nodes)
    }
    const last = nodes.shown
    nodes.shown = item
    if (last?.name !== item.name) nodes.name.textContent = item.name
    if (last?.size !== item.size) nodes.size.textContent = item.size
    if (last?.description !== item.description) {
      if (item.description === undefined) nodes.button.removeAttribute('title')
      else nodes.button.title = item.description
    }
    if (last?.selected !== item.selected) {
      if (item.selected) nodes.button.setAttribute('aria-current', 'true')
      else nodes.button.removeAttribute('aria-current')
    }
    return nodes
  }
}

/** Puts the nodes in a parent, in order, moving only when they aren't. */
function order(parent: HTMLElement, nodes: readonly HTMLElement[]): void {
  const children = parent.children
  if (children.length === nodes.length && nodes.every((node, index) => children[index] === node)) return
  parent.replaceChildren(...nodes)
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className !== undefined) node.className = className
  return node
}
