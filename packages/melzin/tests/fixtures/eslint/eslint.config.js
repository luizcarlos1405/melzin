// The built plugin by its path, since the fixture has no node_modules of its own.
import svelte from 'eslint-plugin-svelte'
import melzin from '../../../dist/eslint.js'

export default [...svelte.configs.recommended, melzin.views(svelte)]
