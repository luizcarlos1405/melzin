import Inline from './Inline.svelte'

export default { component: Inline }

export const Empty = { args: { label: 'Name' } }
export const Filled = { args: { label: 'Name', value: 'Ana', count: 3 } }
