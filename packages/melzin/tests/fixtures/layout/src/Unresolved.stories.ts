import type { Meta } from 'melzin'
import Unresolved from './Unresolved.svelte'

// The component imports a file that isn't there: Vite can't resolve it, so the story doesn't load.
export default { component: Unresolved } satisfies Meta<typeof Unresolved>

export const Default = {}
