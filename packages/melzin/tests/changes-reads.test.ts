// What a file loads, read for what a change touches: a module's and a view's imports, the files they point
// to and their patterns (analyzer/loads.ts), and what stylesheets and HTML pages name, and where each name
// can lead (changes/refs.ts). Pure: no server, no disk.

import { describe, expect, test } from 'bun:test'
import { resolve } from 'node:path'
import { readSource } from '../src/analyzer/index.ts'
import { cssFiles, cssRefs, fileAt, pageRefs, parseJsonc, placeOf, type Places } from '../src/changes/refs.ts'

/** Melzin's package: its Svelte reads the components written here. */
const PACKAGE = resolve(import.meta.dir, '..')

const sorted = (values: readonly string[]) => [...values].sort()
/** What styles name, each found where they say it's written. */
const named = (styles: string) =>
  cssRefs(styles).map(({ specifier, kind, at }) => {
    expect(styles.slice(at, at + specifier.length)).toBe(specifier)
    return `${kind} ${specifier}`
  })

describe('what a module or a view loads', () => {
  test('every import that stays when the code runs, used or not, and what a config requires', async () => {
    const source = [
      "import type { Poll } from './types.ts'",
      "import { type Vote } from './vote-types.ts'",
      "import { unused } from './unused.ts'",
      "import './side.css'",
      "export { format } from './format.ts'",
      "export type { Money } from './money.ts'",
      "export * from './all.ts'",
      "const lazy = () => import('./lazy.ts')",
      "const plugin = require('./plugin.cjs')",
    ].join('\n')
    const { loads } = (await readSource('src/module.ts', source, PACKAGE))!
    expect(sorted(loads.specifiers)).toEqual(['./all.ts', './format.ts', './lazy.ts', './plugin.cjs', './side.css', './unused.ts', './vote-types.ts'])
    expect(loads).toMatchObject({ urls: [], globs: [], styles: [] })
  })

  test('the files it points to, and the patterns of those it may load', async () => {
    const source = [
      'const page = (name: string) => import(`./pages/${name}.ts`)',
      "const part = (name: string) => import('./parts/' + name + '.js')",
      'const any = (name: string) => import(name)',
      // Any file, as import(name) can load: no pattern
      'const anyTs = (name: string) => import(`${name}.ts`)',
      "const icons = import.meta.glob('./icons/*.svg', { eager: true })",
      "const more = import.meta.glob(['./a/*.ts', '!./a/skip.ts', '/src/b/**/*.ts'], { base: './lib' })",
      "const shared = import.meta.glob('../shared/*.ts', { base: './lib/' })",
      "const logo = new URL('./logo.png', import.meta.url)",
      'const flag = (code: string) => new URL(`./flags/${code}.svg`, import.meta.url)',
      "const components = new URL('components/', import.meta.url)",
      "const elsewhere = new URL('./x.png', 'https://example.com')",
    ].join('\n')
    const { loads } = (await readSource('src/module.ts', source, PACKAGE))!
    expect(loads.specifiers).toEqual([])
    expect(sorted(loads.urls)).toEqual(['./logo.png', 'components/'])
    expect(sorted(loads.globs)).toEqual(['./flags/*.svg', './icons/*.svg', './lib/../shared/*.ts', './lib/a/*.ts', './pages/*.ts', './parts/*.js', '/src/b/**/*.ts'])
    // Placed, as a file's names are
    expect(placeOf('./lib/../shared/*.ts', '/app/src/module.ts', { root: '/app', aliases: [] })).toBe('/app/src/shared/*.ts')
  })

  test("a view's scripts, its markup's imports, and its styles, in any language", async () => {
    const source = [
      '<script module lang="ts">',
      "  import { shared } from './shared.ts'",
      '</script>',
      '<script lang="ts">',
      "  import type { Props } from './types.ts'",
      "  import Child from './Child.svelte'",
      '  let { name }: Props = $props()',
      '</script>',
      "<svelte:head><style>@import '/src/head.css';</style></svelte:head>",
      '{#await import(`./icons/${name}.svelte`) then icon}<icon.default />{/await}',
      '<Child />',
      '<style lang="scss">',
      "  @use './tokens' as t;",
      '  .hero { background: url(./hero.png); padding: t.$pad; }',
      '</style>',
    ].join('\n')
    // Svelte's parser doesn't read SCSS: the view is read without its styles
    const { loads } = (await readSource('src/Hero.svelte', source, PACKAGE))!
    expect(sorted(loads.specifiers)).toEqual(['./Child.svelte', './shared.ts'])
    expect(loads.globs).toEqual(['./icons/*.svelte'])
    expect(loads.styles.map(({ lang, text }) => [lang, text.trim().split('\n')[0]])).toEqual([
      ['css', "@import '/src/head.css';"],
      ['scss', "@use './tokens' as t;"],
    ])
  })
})

describe('what a stylesheet names', () => {
  test('what it imports, uses, forwards and points to, but not a URL elsewhere, data, an #id or a variable', () => {
    const css = [
      "@use 'sass:math';",
      "@use './tokens' as t;",
      '@forward "src/list" hide list-reset;',
      "@import 'a', \"b.css\";",
      '@import url(./c.css) screen;',
      '@import url("https://fonts.googleapis.com/css2?family=Inter");',
      '@config "./tailwind.config.js";',
      "@plugin './plugins/forms';",
      ".x { background: url(img/bg.png), url('data:image/png;base64,AAA'), url(#gradient); }",
      '.y { background-image: image-set("a.avif" type("image/avif"), url(b.png) 2x); }',
      '.z { mask: url($icon); src: url(#{$path}/x.woff2); content: url(@{folder}/y.png); color: url(var(--x)); }',
      "@font-face { src: url('../fonts/brand.woff2') format('woff2'); }",
      '.w { background: url($lib/logo.svg); }',
    ].join('\n')
    expect(named(css)).toEqual([
      'style ./tokens',
      'style src/list',
      'style a',
      'style b.css',
      'style ./c.css',
      'script ./tailwind.config.js',
      'script ./plugins/forms',
      'file img/bg.png',
      'file a.avif',
      'file b.png',
      'file ../fonts/brand.woff2',
      'file $lib/logo.svg',
    ])
  })

  test('only what a rule names: not a value in it, nor in the styles that follow one with no ; to end it', () => {
    const rules = {
      "@use 'dark' with ($tone: 'soft', $sizes: 'a', 'b');": ['style dark'],
      "@use 'dark'\n[data-theme='dark']\n  font-family: a, 'b'\n@import './c'": ['style dark', 'style ./c'],
      "@import 'tailwindcss' source('../src') layer(base);": ['style tailwindcss'],
      '@import (reference, optional) "theme", "more" screen,\n  url(./last.css);': ['style theme', 'style more', 'style ./last.css'],
      '@import/* ours */"./a.css" supports(display: grid), "./b.css";': ['style ./a.css'],
      '@import url( "./a (1).css" ) screen, print;': ['style ./a (1).css'],
      '.a { background: image-set(url("./a.png") 1x, "./b.avif" type("image/avif") 2x, "./c.png" 3x); content: "./a.png" }': ['file ./a.png', 'file ./b.avif', 'file ./c.png'],
    }
    for (const [rule, names] of Object.entries(rules)) expect([rule, named(rule)]).toEqual([rule, names])
  })

  test("a CSS module's composes and @value, which take another module's classes and values", () => {
    const css = [
      ".box { composes: base from './base.module.css'; composes: wide tall from \"../layout.module.css\"; composes: reset from global; }",
      "@value brand, accent from './colors.module.css';",
      '@value small: (max-width: 600px);',
    ].join('\n')
    expect(named(css)).toEqual(['style ./base.module.css', 'style ../layout.module.css', 'style ./colors.module.css'])
  })

  const places: Places = { root: '/app', aliases: [{ find: '$lib', replacement: '/app/src/lib' }, { find: /^\/imports\//, replacement: '/app/imports/' }] }

  test('the files a name can be: from its file, the root or an alias, with what an @import can leave out', () => {
    const from = '/app/src/ui/hero.scss'
    expect(cssFiles({ specifier: './hero.png?inline', kind: 'file' }, from, 'scss', places)).toEqual(['/app/src/ui/hero.png'])
    expect(cssFiles({ specifier: '/img/bg.png', kind: 'file' }, from, 'scss', places)).toEqual(['/app/img/bg.png'])
    expect(cssFiles({ specifier: 'b.css', kind: 'style' }, from, 'css', places)).toEqual(['/app/src/ui/b.css', '/app/src/ui/_b.css'])
    expect(cssFiles({ specifier: '$lib/theme.css', kind: 'style' }, from, 'css', places)).toEqual(['/app/src/lib/theme.css', '/app/src/lib/_theme.css'])
    expect(cssFiles({ specifier: '/imports/ui/x.css', kind: 'style' }, from, 'css', places)).toEqual(['/app/imports/ui/x.css', '/app/imports/ui/_x.css'])
    // Sass's partials and indexes, in either syntax, or plain CSS
    const tokens = cssFiles({ specifier: '../tokens', kind: 'style' }, from, 'scss', places)
    for (const each of ['/app/src/tokens', '/app/src/_tokens.scss', '/app/src/tokens.sass', '/app/src/tokens.css', '/app/src/tokens/_index.scss', '/app/src/tokens/index.css']) expect(tokens).toContain(each)
    expect(cssFiles({ specifier: './theme', kind: 'style' }, '/app/src/app.less', 'less', places)).toContain('/app/src/theme.less')
    expect(cssFiles({ specifier: './plugins/forms', kind: 'script' }, '/app/src/app.css', 'css', places)).toContain('/app/src/plugins/forms.js')
    expect(cssFiles({ specifier: '~some-package/theme.css', kind: 'style' }, from, 'scss', places)).toEqual([])
  })

  test('a pattern, as an alias, the root or its file place it', () => {
    expect(placeOf('./icons/*.svg', '/app/src/ui/Icons.svelte', places)).toBe('/app/src/ui/icons/*.svg')
    expect(placeOf('/src/**/*.ts', '/app/src/ui/Icons.svelte', places)).toBe('/app/src/**/*.ts')
    expect(placeOf('$lib/icons/*.svg', '/app/src/ui/Icons.svelte', places)).toBe('/app/src/lib/icons/*.svg')
    // An alias to a package isn't a file of the project's
    expect(placeOf('theme/dark.css', '/app/src/app.css', { root: '/app', aliases: [{ find: 'theme', replacement: 'some-theme' }] })).toBeUndefined()
  })
})

describe('what an HTML page names', () => {
  test('its scripts, stylesheets, images and media, the code of its own scripts, and what its styles name', () => {
    const html = [
      '<!doctype html>',
      '<html><head>',
      '<link rel="stylesheet" href="../site.css">',
      '<link rel="icon" href="/favicon.ico">',
      '<link rel="preconnect" href="https://fonts.gstatic.com">',
      '<script type="module" src="./app.js"></script>',
      "<script type=\"module\">import { greet } from '/src/lib/greet.ts'; greet()</script>",
      '<script type="importmap">{"imports": {}}</script>',
      // A script with a src runs that file, not its own text
      '<script src="./legacy.js">ignored()</script>',
      "<style>@import './print.css'; body { background: url(bg.png) }</style>",
      "</head><body style=\"background-image: url('/img/hero.jpg')\">",
      '<img src="logo.svg" srcset="logo@2x.png 2x, logo@3x.png 3x" alt="">',
      '<a href="other.html">Other</a>',
      '<video poster=poster.jpg><source src="clip.mp4"></video>',
      '</body></html>',
    ].join('\n')
    expect(pageRefs(html)).toMatchObject({
      addresses: ['../site.css', '/favicon.ico', './app.js', './legacy.js', 'logo.svg', 'logo@2x.png', 'logo@3x.png', 'poster.jpg', 'clip.mp4'],
      scripts: ["import { greet } from '/src/lib/greet.ts'; greet()"],
      css: [
        { specifier: './print.css', kind: 'style' },
        { specifier: 'bg.png', kind: 'file' },
        { specifier: '/img/hero.jpg', kind: 'file' },
      ],
    })
  })

  test('an address leads from the page, served at its path from the root', () => {
    const places: Places = { root: '/app', aliases: [] }
    expect(fileAt('../site.css', '/app/designs/home/home.html', places)).toBe('/app/designs/site.css')
    expect(fileAt('/src/shared/site.css?v=2#top', '/app/designs/home/home.html', places)).toBe('/app/src/shared/site.css')
    expect(fileAt('my%20photo.png', '/app/designs/home/home.html', places)).toBe('/app/designs/home/my photo.png')
  })
})

test('tsconfig.json, with its comments and trailing commas', () => {
  const text = [
    '{',
    '  // The workspace\'s',
    '  "extends": "./tsconfig.base.json", /* and its own */',
    '  "compilerOptions": { "paths": { "$lib/*": ["src/lib/*"] }, },',
    '  "include": ["src/**/*.ts", "http://example.com//x", "a\\"b"],',
    '}',
  ].join('\n')
  expect(parseJsonc(text)).toEqual({ extends: './tsconfig.base.json', compilerOptions: { paths: { '$lib/*': ['src/lib/*'] } }, include: ['src/**/*.ts', 'http://example.com//x', 'a"b'] })
  expect(() => parseJsonc('{ "extends": }')).toThrow()
})
