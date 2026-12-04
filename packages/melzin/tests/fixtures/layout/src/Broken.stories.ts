import type { Meta } from 'melzin'
import Broken from './Broken.svelte'

// No args: the component reads `items.length` from undefined while it renders.
export default { component: Broken } satisfies Meta<typeof Broken>

export const MissingItems = {}
