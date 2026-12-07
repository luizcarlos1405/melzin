// link-props and each-key: the links and the lists in a view's markup.

import type { Finding } from '../../types.ts'
import type { ReadView } from '../../svelte.ts'

/** The links to the app's own pages written in the view: href="/polls", href={`/polls/${id}`}, on <a>, <area> and components. */
export function appLinks(_view: ReadView): Finding[] {
  return []
}

/** {#each options as option}, without (option.id), over a list that can change. */
export function unkeyedLists(_view: ReadView): Finding[] {
  return []
}
