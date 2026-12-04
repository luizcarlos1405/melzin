// The size and theme filters in the toolbar: for each, a button that opens a menu of checkboxes, one
// for each of the board's sizes (or themes). They write what the core says the filters hide, and send
// each change on; the core keeps one of each shown, and a menu then shows that one checked.

import { optionsOf, type FilterKind, type Filters } from '../core/filters.ts'
import type { Board } from '../core/types.ts'

export interface FilterElements {
  sizes: HTMLButtonElement
  sizesMenu: HTMLElement
  themes: HTMLButtonElement
  themesMenu: HTMLElement
}

const WORDS: Record<FilterKind, string> = { sizes: 'Sizes', themes: 'Themes' }

export class FilterMenus {
  readonly #elements: FilterElements
  readonly #change: (kind: FilterKind, name: string, shown: boolean) => void
  /** The options each menu lists, to tell when the board changed them. */
  readonly #listed: Record<FilterKind, string> = { sizes: '', themes: '' }

  constructor(elements: FilterElements, change: (kind: FilterKind, name: string, shown: boolean) => void) {
    this.#elements = elements
    this.#change = change
    for (const kind of ['sizes', 'themes'] as const) {
      const { button, menu } = this.#of(kind)
      // Above its button, which is at the bottom of the screen
      menu.addEventListener('beforetoggle', (event) => {
        if ((event as ToggleEvent).newState !== 'open') return
        const box = button.getBoundingClientRect()
        menu.style.left = `${Math.round(box.left)}px`
        menu.style.bottom = `${Math.round(innerHeight - box.top + 8)}px`
      })
      menu.addEventListener('change', (event) => {
        const input = event.target
        if (input instanceof HTMLInputElement) this.#change(kind, input.value, input.checked)
      })
    }
  }

  /** Lists the board's sizes and themes, checked as the filters show them. A kind with one or none has no button. */
  render(board: Board, filters: Filters): void {
    for (const kind of ['sizes', 'themes'] as const) {
      const { button, menu } = this.#of(kind)
      const options = optionsOf(board, kind)
      button.hidden = options.length < 2
      if (button.hidden) {
        if (menu.matches(':popover-open')) menu.hidePopover()
        continue
      }
      const listed = JSON.stringify([options, board.sizes])
      if (listed !== this.#listed[kind]) {
        this.#listed[kind] = listed
        menu.replaceChildren(...options.map((name) => this.#item(board, kind, name)))
      }
      const shown = options.filter((name) => !filters[kind].includes(name))
      for (const input of menu.querySelectorAll('input')) {
        input.checked = shown.includes(input.value)
        // The last one shown stays
        input.disabled = input.checked && shown.length === 1
      }
      const label = button.querySelector('.tool-label')
      if (label !== null) label.textContent = shown.length === options.length ? WORDS[kind] : `${WORDS[kind]} ${shown.length}/${options.length}`
      button.classList.toggle('is-filtered', shown.length < options.length)
    }
  }

  #of(kind: FilterKind): { button: HTMLButtonElement; menu: HTMLElement } {
    return kind === 'sizes' ? { button: this.#elements.sizes, menu: this.#elements.sizesMenu } : { button: this.#elements.themes, menu: this.#elements.themesMenu }
  }

  #item(board: Board, kind: FilterKind, name: string): HTMLLabelElement {
    const item = document.createElement('label')
    item.className = 'menu-item'
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.value = name
    const text = document.createElement('span')
    text.className = 'menu-name'
    text.textContent = name
    item.append(input, text)
    const size = kind === 'sizes' ? board.sizes?.find((each) => each.name === name) : undefined
    if (size !== undefined) {
      const note = document.createElement('span')
      note.className = 'menu-note'
      note.textContent = `${size.width} × ${size.height}`
      item.append(note)
    }
    return item
  }
}
