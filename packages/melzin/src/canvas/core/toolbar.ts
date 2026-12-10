// What the toolbar shows that the core works out: how far the pictures made out of sight have got.
// The toolbar's view (ui/Toolbar.svelte) shows it as it is.

import type { Progress } from './pictures.ts'

/** What the toolbar says of the pictures made out of sight while they're made; null when none are left to make. */
export function picturesNote({ done, total }: Progress): string | null {
  return total > 0 && done < total ? `Pictures ${done} of ${total}` : null
}
