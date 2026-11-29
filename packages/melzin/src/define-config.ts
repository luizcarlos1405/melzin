// `melzin/config`, for melzin.config.ts: `defineConfig` and the config's type. Separate from `melzin`,
// as Vitest's is, because the config's `vite` option brings Vite's types, which story files don't need.

import type { MelzinConfig } from './config.ts'

export type { MelzinConfig } from './config.ts'

/** Types melzin.config.ts: `export default defineConfig({ stories: ['src/**\/*.stories.ts'] })`. */
export function defineConfig(config: MelzinConfig): MelzinConfig {
  return config
}
