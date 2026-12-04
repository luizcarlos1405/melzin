import type { Meta } from 'melzin'
import Typo from './Typo.svelte'

// Typo.svelte doesn't compile: its story doesn't load.
export default { component: Typo, args: { name: 'Ana' } } satisfies Meta<typeof Typo>

export const Default = {}
