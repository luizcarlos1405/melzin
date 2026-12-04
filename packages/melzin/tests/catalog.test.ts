// The catalog: what a project's views share, for the AI agent that writes them. What a stylesheet
// defines, the icons the views use, the text `melzin catalog` prints, and, on the catalog fixture,
// the route that reads it all from the files with no browser, and the command.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFile, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { glob } from 'tinyglobby'
import { reexported } from '../src/catalog/build.ts'
import { readStylesheet } from '../src/catalog/css.ts'
import { declarations, formatCatalog } from '../src/catalog/format.ts'
import { iconSet, iconsFolder, iconsOf, type ViewImports } from '../src/catalog/icons.ts'
import type { Catalog, CatalogView } from '../src/catalog/types.ts'
import { COLUMNS } from '../src/commands/text.ts'
import { VERSION } from '../src/package.ts'
import { CATALOG_PATH } from '../src/routes/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { FIXTURES, HOOK_TIMEOUT, TEST_TIMEOUT, makeProject, runCli, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

describe('readStylesheet', () => {
  test('its variables by where they are declared, its classes, @keyframes, fonts and @imports', () => {
    const css = `@import 'tailwindcss';
      @import url("./tokens.css") layer(base);
      /* The page's */
      :root {
        --space: 8px;
        /* a comment; with a ; in it */
        --font: 'Inter', sans-serif;
      }
      [data-theme="dark"] { --ink: white; }
      @media (prefers-color-scheme: dark) {
        :root { --ink: #eee; }
      }
      .card {
        --pad: 4px;
        & .title, &:hover { color: red; }
        .icon { width: 1em }
        @media (width > 600px) { --pad: 8px; }
      }
      @keyframes "pop" { 50% { scale: 1.1 } }
      @-webkit-keyframes spin { to { rotate: 1turn } }
      @font-face { font-family: 'Brand Sans'; src: local('Brand Sans'); }
      a[href$=".pdf"], [class~="x.y"] { content: ".not-a-class"; }`
    expect(readStylesheet(css)).toEqual({
      variables: [
        { where: ':root', name: '--space', value: '8px' },
        { where: ':root', name: '--font', value: "'Inter', sans-serif" },
        { where: '[data-theme="dark"]', name: '--ink', value: 'white' },
        { where: '@media (prefers-color-scheme: dark) :root', name: '--ink', value: '#eee' },
        { where: '.card', name: '--pad', value: '4px' },
        { where: '@media (width > 600px) .card', name: '--pad', value: '8px' },
      ],
      classes: ['card', 'title', 'icon'],
      keyframes: ['pop', 'spin'],
      fonts: ['Brand Sans'],
      imports: ['tailwindcss', './tokens.css'],
    })
  })

  test("Tailwind 4's @theme declares variables, and its @utility makes a class", () => {
    const css = `@import 'tailwindcss';
      @theme { --color-brand: oklch(0.6 0.2 30); --font-display: 'Brand Sans'; }
      @theme inline { --color-ink: var(--ink); }
      @utility scroll-snap { scroll-snap-type: x mandatory; }`
    expect(readStylesheet(css)).toEqual({
      variables: [
        { where: '@theme', name: '--color-brand', value: 'oklch(0.6 0.2 30)' },
        { where: '@theme', name: '--font-display', value: "'Brand Sans'" },
        { where: '@theme inline', name: '--color-ink', value: 'var(--ink)' },
      ],
      classes: ['scroll-snap'],
      keyframes: [],
      fonts: [],
      imports: ['tailwindcss'],
    })
  })
})

/** A view's imports, as the catalog has them for the icons. */
function viewImports(file: string, imports: ViewImports['info']['imports'], svgs = 0, resolved?: Record<string, string>): ViewImports {
  return { file, info: { imports, svgs }, ...(resolved === undefined ? {} : { resolved }) }
}

describe('iconsOf', () => {
  test('the icons the views take from icon packages, by package, each with the views that use it', () => {
    const icons = iconsOf([
      viewImports('src/Nav.svelte', [
        { specifier: '@lucide/svelte', names: ['Menu', 'X as Close', 'type IconProps'] },
        { specifier: 'svelte-hero-icons', names: ['Icon', 'Heart'] },
        { specifier: './Logo.svelte', names: ['Logo'] },
      ]),
      viewImports(
        'src/Card.svelte',
        [
          { specifier: '@lucide/svelte/icons/heart', names: ['HeartIcon'] },
          { specifier: '@lucide/svelte', names: ['Menu'] },
          { specifier: '~icons/mdi/account-box', names: ['AccountBox'] },
        ],
        2,
      ),
    ])
    expect(icons).toEqual({
      sets: [
        {
          package: '@lucide/svelte',
          icons: [
            { name: 'heart', views: ['src/Card.svelte'] },
            { name: 'Menu', views: ['src/Card.svelte', 'src/Nav.svelte'] },
            { name: 'X', views: ['src/Nav.svelte'] },
          ],
        },
        { package: '~icons/mdi', icons: [{ name: 'account-box', views: ['src/Card.svelte'] }] },
        { package: 'svelte-hero-icons', icons: [{ name: 'Heart', views: ['src/Nav.svelte'] }] },
      ],
      local: [],
      inline: ['src/Card.svelte'],
    })
    expect(iconSet({ specifier: 'svelte', names: ['onMount'] })).toBeUndefined()
  })

  test("every file in the icons folders the views import from, with the views that use each; an index's names found as files", () => {
    const folder = ['src/lib/icons/arrow-left-icon.svg', 'src/lib/icons/Heart.svelte', 'src/lib/icons/star.svg', 'src/lib/icons/Unused.svelte']
    const icons = iconsOf(
      [
        viewImports('src/Nav.svelte', [{ specifier: '$lib/icons/Heart.svelte', names: ['Heart'] }], 0, { '$lib/icons/Heart.svelte': 'src/lib/icons/Heart.svelte' }),
        viewImports('src/Card.svelte', [{ specifier: '$lib/icons', names: ['Star', 'ArrowLeft as Back'] }], 0, { '$lib/icons': 'src/lib/icons/index.ts' }),
        viewImports('src/Logo.svelte', [{ specifier: './logo.svg', names: ['logo'] }], 1),
      ],
      { 'src/lib/icons': folder },
    )
    expect(icons.local).toEqual([
      { file: 'src/lib/icons/arrow-left-icon.svg', views: ['src/Card.svelte'] },
      { file: 'src/lib/icons/Heart.svelte', views: ['src/Nav.svelte'] },
      { file: 'src/lib/icons/star.svg', views: ['src/Card.svelte'] },
      { file: 'src/lib/icons/Unused.svelte', views: [] },
    ])
    expect([icons.sets, icons.inline]).toEqual([[], ['src/Logo.svelte']])
    // The nearest folder named icons, not one in a package
    expect(['src/lib/icons/Heart.svelte', 'src/icons/brand/x.svg', 'src/Card.svelte', 'node_modules/kit/icons/a.svelte'].map(iconsFolder)).toEqual([
      'src/lib/icons',
      'src/icons',
      undefined,
      undefined,
    ])
  })
})

/** A catalog with nothing in it but what a test gives. */
function catalogOf(parts: Partial<Catalog> = {}): Catalog {
  return {
    version: '0.2.0',
    project: 'shop',
    root: '/work/shop',
    stories: 0,
    sizes: [{ name: 'mobile', width: 390, height: 844 }],
    themes: { attribute: 'data-theme', values: [], from: 'css', sources: [] },
    preview: 'melzin.preview.ts',
    stylesheets: [],
    views: [],
    icons: { sets: [], local: [], inline: [] },
    problems: [],
    ...parts,
  }
}

/** A view that was read, with what a test gives it. */
function viewOf(file: string, info: Partial<NonNullable<CatalogView['info']>>, stories: string[] = [`${file.replace(/\.svelte$/, '.stories.ts')}:Typical`]): CatalogView {
  const read = { file, language: 'ts' as const, props: [], callbacks: [], snippets: [], extends: [], types: [], imports: [], svgs: 0, unread: [], stage: 3 as const, ...info }
  return { file, stage: read.stage, stageName: ['exploration', 'states', 'contracts'][read.stage - 1], stories, info: read }
}

describe('formatCatalog', () => {
  test('a few lines: the sizes, themes, global styles, the views with their props, the icons and the problems', () => {
    const brand = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900'].map((step, at) => ({ where: ':root', name: `--brand-${step}`, value: `oklch(0.${97 - at * 6} 0.1${at} 45)` }))
    const catalog = catalogOf({
      stories: 3,
      sizes: [
        { name: 'mobile', width: 390, height: 844 },
        { name: 'desktop', width: 1280, height: 800 },
      ],
      themes: { attribute: 'data-theme', values: ['light', 'dark'], from: 'css', sources: ['src/app.css'] },
      stylesheets: [
        {
          file: 'src/app.css',
          variables: [{ where: ':root', name: '--space', value: '8px' }, ...brand, { where: '[data-theme="dark"]', name: '--ink', value: 'white' }],
          classes: ['card', 'visually-hidden'],
          keyframes: ['pop'],
          fonts: ['Brand Sans'],
          imports: ['tailwindcss', './tokens.css'],
        },
        { file: 'node_modules/@fontsource/inter/index.css', variables: [], classes: [], keyframes: [], fonts: [], imports: [], package: '@fontsource/inter' },
      ],
      views: [
        { file: 'src/Broken.svelte', stories: ['src/Broken.stories.ts:Default'], problem: "it doesn't parse at 2:32: Unexpected token" },
        viewOf(
          'src/Cart.svelte',
          {
            props: [
              { name: 'items', type: 'readonly Item[]', optional: false, doc: 'The items, in the order they were added. Never sorted.' },
              { name: 'currency', type: 'string', optional: true, default: "'EUR'" },
            ],
            callbacks: [
              { name: 'oncheckout', type: '(order: { id: string }) => Promise<void>', optional: false, doc: 'Pays.' },
              { name: 'onclear', optional: true, default: 'undefined' },
            ],
            snippets: [
              { name: 'footer', type: 'Snippet', optional: true },
              { name: 'header', optional: false },
            ],
            rest: 'rest',
            extends: ['HTMLAttributes<HTMLDivElement>'],
            types: [{ name: 'Item', text: 'interface Item { id: string; label: string }' }],
            svgs: 1,
          },
          ['src/Cart.stories.ts:Empty', 'src/Cart.stories.ts:Full'],
        ),
      ],
      icons: {
        sets: [{ package: '@lucide/svelte', icons: [{ name: 'ShoppingCart', views: ['src/Cart.svelte'] }] }],
        local: [{ file: 'src/lib/icons/Logo.svelte', views: [] }],
        inline: ['src/Cart.svelte'],
      },
      problems: [{ file: 'src/Untitled.stories.ts', message: "its default export names no component it imports, so the catalog can't find its view" }],
    })
    expect(formatCatalog(catalog)).toBe(`shop: 3 stories of 2 views. Paths are from the project's root.

Sizes: mobile 390 × 844, desktop 1280 × 800
Themes: light and dark, as data-theme on <html> (found in src/app.css)

Global styles (melzin.preview.ts loads them)
  src/app.css
    :root { --space: 8px;
      --brand-{50,100,200,300,400,500,600,700,800,900}: oklch(0.97 0.10 45) to oklch(0.43 0.19 45);
    }
    [data-theme="dark"] { --ink: white; }
    classes .card .visually-hidden
    @keyframes pop
    @font-face Brand Sans
    imports tailwindcss, ./tokens.css
  node_modules/@fontsource/inter/index.css, from the package @fontsource/inter: not read

Views (the components the stories show; a component with no stories isn't listed)
  src/Broken.svelte · 1 story in src/Broken.stories.ts: Default
    not read: it doesn't parse at 2:32: Unexpected token
  src/Cart.svelte · contracts (stage 3) · 2 stories in src/Cart.stories.ts: Empty, Full
    items: readonly Item[]  The items, in the order they were added.
    currency?: string = 'EUR'
    footer?: Snippet
    header (a snippet)
    oncheckout(order: { id: string }): Promise<void>  Pays.
    onclear?(…) = undefined
    ...rest
    and the props of HTMLAttributes<HTMLDivElement>
    interface Item { id: string; label: string }

Icons
  @lucide/svelte: ShoppingCart (src/Cart.svelte)
  src/lib/icons/: Logo.svelte
  inline <svg> in src/Cart.svelte

Problems
  src/Untitled.stories.ts: its default export names no component it imports, so the catalog can't
    find its view
`)
  })

  test('what there is none of: a preview file, themes, views, icons', () => {
    const empty = formatCatalog(catalogOf({ preview: null }))
    expect(empty.split('\n')).toEqual([
      "shop: no stories yet. Paths are from the project's root.",
      '',
      'Sizes: mobile 390 × 844',
      'Themes: none, as there is no preview file to load CSS',
      '',
      'Global styles: none, as there is no preview file to load them (melzin.preview.ts)',
      '',
      'Views: none yet. A view is a component a story file names: export default { component: Poll }',
      '',
      'Icons: none imported.',
      '',
    ])
    expect(formatCatalog(catalogOf()).split('\n').slice(3, 6)).toEqual(['Themes: none (none found in the CSS the preview file loads)', '', 'Global styles: none (melzin.preview.ts loads no CSS)'])
    const named = catalogOf({ themes: { attribute: 'class', values: ['light', 'dark', 'sepia'], from: 'config', sources: [] } })
    expect(formatCatalog(named).split('\n')[3]).toBe('Themes: light, dark and sepia, as a class on <html> (named in the config)')
    const off = catalogOf({ themes: { attribute: 'data-theme', values: [], from: 'off', sources: [] } })
    expect(formatCatalog(off).split('\n')[3]).toBe('Themes: off, as the config says')
  })

  test('lines of at most 100 columns, docs cut to their first sentence, and lists to their first 200 items', () => {
    const tones = Array.from({ length: 30 }, (_, at) => `'tone-${at}'`).join(' | ')
    const fields = Array.from({ length: 20 }, (_, at) => `field${at}: string`).join('; ')
    const catalog = catalogOf({
      stories: 40,
      stylesheets: [{ file: 'src/app.css', variables: [], classes: Array.from({ length: 250 }, (_, at) => `c-${at}`), keyframes: [], fonts: [], imports: [] }],
      views: [
        viewOf(
          'src/Long.svelte',
          {
            props: [{ name: 'tone', type: tones, optional: true, doc: `${'A long first sentence that goes on '.repeat(5)}until it ends. And a second one.` }],
            callbacks: [{ name: 'onpick', type: `(pick: { ${fields} }) => void`, optional: false }],
            types: [{ name: 'Wide', text: `interface Wide { ${fields} }` }],
            unread: [`the props' type, ${'Wrapped<'.repeat(5)}Base${'>'.repeat(5)}, isn't an interface or an object's type of the view's own, so the analyzer doesn't list it prop by prop`],
          },
          Array.from({ length: 40 }, (_, at) => `src/Long.stories.ts:SomeLongStoryName${at}`),
        ),
      ],
      icons: { sets: [], local: [], inline: Array.from({ length: 5 }, (_, at) => `src/View${at}.svelte`) },
    })
    const text = formatCatalog(catalog)
    expect(text.split('\n').filter((line) => line.length > COLUMNS)).toEqual([])
    // Unwrapped, to look for what may break across lines
    const flat = text.replace(/\n +/g, ' ')
    expect(flat).toContain('.c-199 … and 50 more')
    expect(flat).not.toContain('.c-200')
    expect(flat).toContain('that goes on until it ends.')
    expect(flat).not.toContain('And a second one.')
    expect(flat).toContain('SomeLongStoryName38, SomeLongStoryName39')
    // A member's name and its type stay on a line
    expect(text).not.toMatch(/field\d+:\n/)
    expect(flat).toContain('Icons: none imported; src/View0.svelte, src/View1.svelte, src/View2.svelte and 2 more draw inline <svg>.')
  })

  test('a numbered scale, three or more in a row, is one declaration, and a long value is cut', () => {
    const scale = ['100', '500', '900'].map((step) => ({ name: `--brand-${step}`, value: `#${step}` }))
    expect(declarations([...scale, { name: '--gap-1', value: '4px' }, { name: '--gap-2', value: '8px' }], 92)).toEqual(['--brand-{100,500,900}: #100 to #900;', '--gap-1: 4px;', '--gap-2: 8px;'])
    expect(declarations(scale.map((each) => ({ ...each, value: 'red' })), 92)).toEqual(['--brand-{100,500,900}: red;'])
    expect(declarations(scale.map((each) => ({ ...each, value: `oklch(0.${each.name.slice(-3)} 0.2 30)` })), 40)).toEqual(['--brand-{100,500,900}: oklch(…);'])
    expect(declarations([{ name: '--font', value: 'a'.repeat(200) }], 40)).toEqual([`--font: ${'a'.repeat(30)}…;`])
  })
})

describe('reexported', () => {
  test('follows what a module exports again to where it comes from, as the catalog follows a view', () => {
    expect(reexported('index.ts', "export { default as Card } from './Card.svelte'", 'Card')).toEqual({ specifier: './Card.svelte', imported: 'default' })
    const kit = "import Root, { type ButtonProps } from './button.svelte'\nexport { Root, Root as Button, type ButtonProps }"
    expect(reexported('index.ts', kit, 'Button')).toEqual({ specifier: './button.svelte', imported: 'default' })
    expect(reexported('index.ts', "export { Card as default } from './cards.ts'", 'default')).toEqual({ specifier: './cards.ts', imported: 'Card' })
    expect(reexported('index.ts', "import Card from './Card.svelte'\nexport default Card", 'default')).toEqual({ specifier: './Card.svelte', imported: 'default' })
    // Defined there, not exported, from every export of another module, or not read
    expect(reexported('index.ts', 'export const Card = {}', 'Card')).toBeUndefined()
    expect(reexported('index.ts', "export { default as Card } from './Card.svelte'", 'Star')).toBeUndefined()
    expect(reexported('index.ts', "export * from './cards.ts'", 'Card')).toBeUndefined()
    expect(reexported('index.ts', 'export {', 'Card')).toBeUndefined()
  })
})

/** A folder's files, by their paths from it, but not its node_modules. */
async function filesIn(folder: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const file of await glob(['**/*'], { cwd: folder, ignore: ['**/node_modules/**'] })) files[file] = await readFile(join(folder, file), 'utf8')
  return files
}

describe('on the catalog fixture', () => {
  const FIXTURE = join(FIXTURES, 'catalog')
  let server: MelzinServer
  beforeAll(async () => {
    server = await serve('catalog')
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
  }, HOOK_TIMEOUT)

  test('GET /__melzin/catalog.json: read from the files, with no browser', async () => {
    const answer = await fetch(new URL(CATALOG_PATH, server.url))
    expect([answer.status, answer.headers.get('content-type')]).toEqual([200, 'application/json; charset=utf-8'])
    const catalog = (await answer.json()) as Catalog
    expect(catalog).toMatchObject({
      version: VERSION,
      project: 'fixture-catalog',
      root: await realpath(FIXTURE),
      stories: 7,
      sizes: [
        { name: 'mobile', width: 390, height: 844 },
        { name: 'tablet', width: 768, height: 1024 },
        { name: 'desktop', width: 1280, height: 800 },
      ],
      themes: { attribute: 'data-theme', values: ['light', 'dark'], from: 'css', sources: ['src/app.css'] },
      preview: 'melzin.preview.ts',
    })
    // The preview file's stylesheet, then the one it @imports
    expect(catalog.stylesheets).toEqual([
      {
        file: 'src/app.css',
        variables: [
          { where: ':root', name: '--space', value: '8px' },
          { where: ':root', name: '--ink', value: '#1c1917' },
          { where: "[data-theme='dark']", name: '--ink', value: '#fafaf9' },
        ],
        classes: ['visually-hidden'],
        keyframes: ['pop'],
        fonts: ['Brand Sans'],
        imports: ['./tokens.css'],
      },
      {
        file: 'src/tokens.css',
        variables: ['100', '500', '900'].map((step) => ({ where: ':root', name: `--brand-${step}`, value: expect.stringMatching(/^#/) })),
        classes: [],
        keyframes: [],
        fonts: [],
        imports: [],
      },
    ])
    // Card's view comes through the config's alias and its folder's index; Untitled names no view it imports
    expect(catalog.views.map(({ file, stage, stories, problem }) => ({ file, stage, stories, problem }))).toEqual([
      { file: 'src/Broken.svelte', stage: undefined, stories: ['src/Broken.stories.ts:Default'], problem: expect.stringContaining("it doesn't parse at 2:32") },
      { file: 'src/Inline.svelte', stage: 3, stories: ['src/Inline.stories.ts:Empty', 'src/Inline.stories.ts:Filled'], problem: undefined },
      { file: 'src/Plain.svelte', stage: 3, stories: ['src/Plain.stories.js:Typical'], problem: undefined },
      { file: 'src/lib/Card.svelte', stage: 3, stories: ['src/Card.stories.ts:Plain', 'src/Card.stories.ts:Loud'], problem: undefined },
    ])
    expect(catalog.views.find((view) => view.file === 'src/Inline.svelte')).toMatchObject({ stageName: 'contracts', info: { file: 'src/Inline.svelte', rest: 'rest', stage: 3 } })
    expect(catalog.icons).toEqual({
      sets: [],
      local: [
        { file: 'src/icons/Heart.svelte', views: ['src/Inline.svelte'] },
        { file: 'src/icons/Star.svelte', views: [] },
      ],
      inline: ['src/Plain.svelte'],
    })
    expect(catalog.problems).toEqual([{ file: 'src/Untitled.stories.ts', message: "its default export names no component it imports, so the catalog can't find its view" }])
  })

  test('melzin catalog prints it from the Melzin running for the project, as text or as JSON', async () => {
    const port = new URL(server.url).port
    const json = await runCli(['catalog', '--port', port, '--json'], { cwd: join(FIXTURE, 'src') })
    expect([json.code, json.err]).toEqual([0, ''])
    const catalog = JSON.parse(json.out) as Catalog
    expect(catalog.views.map((view) => view.file)).toEqual(['src/Broken.svelte', 'src/Inline.svelte', 'src/Plain.svelte', 'src/lib/Card.svelte'])
    const text = await runCli(['catalog', '--port', port], { cwd: FIXTURE })
    expect(text).toEqual({ code: 0, out: formatCatalog(catalog).trimEnd(), err: '' })
    expect(text.out).toContain('\n  src/Inline.svelte · contracts (stage 3) · 2 stories in src/Inline.stories.ts: Empty, Filled\n')
  })

  test('melzin catalog starts a Melzin out of sight when none runs, and takes no stories or files', async () => {
    const root = await makeProject(await filesIn(FIXTURE))
    try {
      const printed = await runCli(['catalog'], { cwd: root })
      expect([printed.code, printed.err]).toEqual([0, ''])
      expect(printed.out.split('\n')[0]).toBe("fixture-catalog: 7 stories of 4 views. Paths are from the project's root.")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
    expect(await runCli(['catalog', 'src/Inline.stories.ts'])).toEqual({
      code: 2,
      out: '',
      err: 'melzin catalog: it takes no stories or files, and was given src/Inline.stories.ts (melzin catalog --help)',
    })
  })
})

describe("a stylesheet Vite can't compile", () => {
  test('is still a global style, read as written, and why Vite failed is a problem', async () => {
    const root = await makeProject({
      'melzin.preview.ts': "import './src/app.css'\n",
      'src/app.css': '@import "tailwindcss";\n\n:root {\n  --ink: #1c1917;\n}\n\n.card {\n  color: var(--ink);\n}\n',
    })
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    try {
      const catalog = (await (await fetch(new URL(CATALOG_PATH, server.url))).json()) as Catalog
      expect(catalog.stylesheets).toEqual([
        { file: 'src/app.css', variables: [{ where: ':root', name: '--ink', value: '#1c1917' }], classes: ['card'], keyframes: [], fonts: [], imports: ['tailwindcss'] },
      ])
      expect(catalog.problems).toEqual([{ file: 'melzin.preview.ts', message: expect.stringMatching(/^some of the CSS it loads couldn't be read: \/src\/app\.css: ./) }])
      expect(formatCatalog(catalog)).toContain('\nGlobal styles (melzin.preview.ts loads them)\n  src/app.css\n    :root { --ink: #1c1917; }\n')
    } finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })
})
