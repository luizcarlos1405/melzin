// Plain JavaScript, and no import of melzin, since the fixture has no node_modules of its own.
export default {
  stories: ['stories/**/*.stories.js', '!stories/drafts/**'],
  preview: 'setup/preview.js',
  alias: { '@ui': 'lib/ui' },
  publicDir: 'static',
  vite: { define: { __BUILD_LABEL__: JSON.stringify('from melzin.config.js') } },
}
