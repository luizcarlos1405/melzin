// What `bun run lint` checks: the components with eslint-plugin-svelte's rules, and the views with
// Melzin's isolation rules too (decision 4).

import { defineConfig } from 'eslint/config'
import svelte from 'eslint-plugin-svelte'
import melzin from 'melzin/eslint'
import ts from 'typescript-eslint'

export default defineConfig(
  svelte.configs.recommended,
  { files: ['**/*.svelte', '**/*.svelte.ts'], languageOptions: { parserOptions: { parser: ts.parser } } },
  melzin.views(svelte),
)
