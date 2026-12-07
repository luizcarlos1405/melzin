// no-svelte-4: the syntax Svelte 5 replaced, which still runs in its legacy mode. Each finding says
// what to write instead, as Svelte's own tools don't: the compiler warns about some of it, only in a
// component that already uses runes, and its migration leaves createEventDispatcher.

import type { Finding } from '../../types.ts'
import type { ReadView } from '../../svelte.ts'

export function svelte4(_view: ReadView, _file: string): Finding[] {
  return []
}
