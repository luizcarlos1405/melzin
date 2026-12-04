import type { Meta } from 'melzin'
import List from './List.svelte'

// No args: List reads `items.length` from undefined while it renders.
export default { component: List } satisfies Meta<typeof List>

export const MissingProps = {}
