// Melzin reads a folder of HTML designs as htmlboard does: the same designs, sections, sizes, names
// and ids, compared here with what htmlboard itself (the npm package, as it is) makes of each folder.

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import * as htmlboard from 'htmlboard'
import { htmlDesigns } from '../src/sources/html.ts'
import { componentPreview, inferCategory, loadManifest, parseDesignMeta, type Manifest } from '../src/sources/htmlboard.ts'
import { FIXTURES } from './helpers.ts'

const page = (head = '', title = 'Page') => `<!doctype html>\n<html>\n<head>\n  <title>${title}</title>\n${head}</head>\n<body><main>x</main></body>\n</html>\n`

/** The canvas as "section | title | file | width x height | category" lines, as htmlboard's tests write it. */
const lines = (manifest: Manifest) =>
  manifest.sections.flatMap((section) => section.artboards.map((board) => `${section.name} | ${board.title} | ${board.file} | ${board.width}x${board.height ?? '-'} | ${board.category ?? '-'}`))

/** htmlboard's own reading, quiet: it says a broken designs.json on the console. */
function theirs(baseDir: string, rootDir?: string): unknown {
  const warn = console.warn
  console.warn = () => {}
  try {
    return htmlboard.loadDesignsManifest(baseDir, rootDir)
  } finally {
    console.warn = warn
  }
}

/** Melzin's reading, which must be htmlboard's. */
function same(baseDir: string, rootDir?: string): Manifest {
  const manifest = loadManifest(baseDir, rootDir)
  expect(manifest).toEqual(theirs(baseDir, rootDir) as Manifest)
  return manifest
}

describe('designs from folders and files, as htmlboard reads them', () => {
  let dir: string
  const write = (file: string, html: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), html)
  }

  test('two folders that differ by their number alone are a section each on the canvas', () => {
    write('set/01-part/first.html', page('', 'First'))
    write('set/02-part/second.html', page('', 'Second'))
    const { sections, designs } = htmlDesigns(dir, [join(dir, 'set')])
    expect(sections).toEqual([{ id: 'html:set:part', name: 'part' }, { id: 'html:set:part-2', name: 'part' }])
    expect(designs.map(({ name, section }) => [name, section])).toEqual([['First', 'html:set:part'], ['Second', 'html:set:part-2']])
  })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'melzin-htmlboard-'))
    write('cover.html', page('', 'Cover'))
    write('10-flyers/2-poster.html', page('  <meta name="htmlboard" content="width=1080, height=1350">\n  <meta name="htmlboard:variant" content="?sky=night · night">\n', 'Poster'))
    write('10-flyers/10-notice.html', page('  <meta name="htmlboard" content="width=1080, height=1350">\n', 'Notice'))
    write('2-screens/01-home.html', page('  <meta name="htmlboard" content="width=390, height=844">\n  <meta name="htmlboard:label" content="light">\n  <meta name="htmlboard:variant" content="?theme=dark · dark">\n', 'Home'))
    write('2-screens/02-about.html', page('  <meta name="htmlboard" content="width=1440">\n', 'About'))
    write('2-screens/partial.html', page('  <meta name="htmlboard" content="skip">\n'))
    write('2-screens/node_modules/x.html', page())
    write('.drafts/y.html', page())
  })

  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  test('without designs.json: folders are sections, prefixes the order, files their own facts', () => {
    const manifest = same(dir)
    expect(manifest.autoDiscovered).toBe(true)
    expect(lines(manifest)).toEqual([
      ' | Cover | cover.html | 1200x- | desktop',
      'screens | Home · light | 2-screens/01-home.html | 390x844 | mobile',
      'screens | Home · dark | 2-screens/01-home.html?theme=dark | 390x844 | mobile',
      'screens | About | 2-screens/02-about.html | 1440x- | desktop',
      'flyers | Poster | 10-flyers/2-poster.html | 1080x1350 | -',
      'flyers | Poster · night | 10-flyers/2-poster.html?sky=night | 1080x1350 | -',
      'flyers | Notice | 10-flyers/10-notice.html | 1080x1350 | -',
    ])
    expect(manifest.sections[1]!.artboards.map((board) => board.id)).toEqual(['screens-home', 'screens-home-theme-dark', 'screens-about'])
  })

  test('a page at more than one size, and where designs.json puts it', () => {
    write(
      '2-screens/03-landing.html',
      page(
        [
          '  <meta name="htmlboard" content="width=1280, category=desktop">',
          '  <meta name="htmlboard:variant" content="width=390, height=844 · mobile">',
          '  <meta name="htmlboard:variant" content="width=768 · tablet">',
          '  <meta name="htmlboard:variant" content="?theme=dark width=390, height=844 · dark mobile">\n',
        ].join('\n'),
        'Landing',
      ),
    )
    const landing = same(dir)
      .sections.flatMap((section) => section.artboards)
      .filter((board) => board.file.startsWith('2-screens/03-landing'))
    expect(landing.map((board) => `${board.title} | ${board.file} | ${board.width}x${board.height ?? '-'} | ${board.category} | ${board.id}`)).toEqual([
      'Landing | 2-screens/03-landing.html | 1280x- | desktop | screens-landing',
      'Landing · mobile | 2-screens/03-landing.html | 390x844 | mobile | screens-landing-mobile',
      'Landing · tablet | 2-screens/03-landing.html | 768x- | tablet | screens-landing-tablet',
      'Landing · dark mobile | 2-screens/03-landing.html?theme=dark | 390x844 | mobile | screens-landing-theme-dark-dark-mobile',
    ])
    write('designs.json', JSON.stringify({ sections: [{ title: 'Web', designs: ['2-screens/03-landing.html'] }] }))
    same(dir)
  })

  test('designs.json curates: its sections first, its values on top, the rest after', () => {
    write(
      'designs.json',
      JSON.stringify({
        title: 'Brand',
        sections: [
          { title: 'Posters', designs: ['10-flyers/2-poster.html', { file: 'cover.html', title: 'The cover', height: 600 }] },
          { title: 'Screens', description: 'The app', designs: ['2-screens/01-home.html?theme=dark', '2-screens/01-home.html'] },
        ],
      }),
    )
    const manifest = same(dir)
    expect(manifest.autoDiscovered).toBe(false)
    expect(manifest.title).toBe('Brand')
    expect(lines(manifest)).toEqual([
      'Posters | Poster | 10-flyers/2-poster.html | 1080x1350 | -',
      'Posters | Poster · night | 10-flyers/2-poster.html?sky=night | 1080x1350 | -',
      'Posters | The cover | cover.html | 1200x600 | desktop',
      'Screens | Home · dark | 2-screens/01-home.html?theme=dark | 390x844 | mobile',
      'Screens | Home · light | 2-screens/01-home.html | 390x844 | mobile',
      'Screens | About | 2-screens/02-about.html | 1440x- | desktop',
      'flyers | Notice | 10-flyers/10-notice.html | 1080x1350 | -',
    ])
  })

  test('"unlisted": "hide", "folder", the Unlisted section and themes', () => {
    write('designs.json', JSON.stringify({ unlisted: 'hide', sections: [{ title: 'Flyers', folder: '10-flyers' }, { title: 'Start', designs: ['cover.html'] }] }))
    expect(lines(same(dir))).toEqual([
      'Flyers | Poster | 10-flyers/2-poster.html | 1080x1350 | -',
      'Flyers | Poster · night | 10-flyers/2-poster.html?sky=night | 1080x1350 | -',
      'Flyers | Notice | 10-flyers/10-notice.html | 1080x1350 | -',
      'Start | Cover | cover.html | 1200x- | desktop',
    ])
    write('designs.json', JSON.stringify({ themes: ['light', 'dark'], sections: [{ folder: './10-flyers/' }, { title: 'Screens', folder: '2-screens' }] }))
    expect(lines(same(dir)).at(-1)).toBe('Unlisted | Cover | cover.html | 1200x- | desktop')
  })

  test('a broken designs.json falls back to the files', () => {
    write('designs.json', '{ nope')
    const problems: string[] = []
    expect(loadManifest(dir, dir, (problem) => problems.push(problem))).toEqual(theirs(dir) as Manifest)
    expect(problems).toHaveLength(1)
    write('designs.json', '{ "sections": [null] }')
    expect(same(dir).autoDiscovered).toBe(true)
  })

  test('files are given from the root the folder is served from', () => {
    const manifest = same(join(dir, '2-screens'), dir)
    expect(manifest.sections[0]!.artboards.map((board) => board.file)).toEqual(['2-screens/01-home.html', '2-screens/01-home.html?theme=dark', '2-screens/02-about.html'])
  })
})

describe("htmlboard's starter designs", () => {
  const designs = join(FIXTURES, 'html', 'design')

  test('the same designs, components each on their own included', () => {
    const manifest = same(designs, join(FIXTURES, 'html'))
    expect(manifest.sections.map((section) => section.name)).toEqual(['screens', 'ui kit', 'components'])
    expect(manifest.sections[2]!.artboards.map((board) => [board.file, board.fit])).toEqual([
      ['design/components/app-sidebar.html?preview', true],
      ['design/components/app-topbar.html?preview', true],
      ['design/components/stat-card.html?preview', true],
      ['design/components/tx-item.html?preview', true],
    ])
  })

  test("a component's page on its own is htmlboard's", () => {
    const folder = join(designs, 'components')
    for (const name of readdirSync(folder)) {
      const preview = componentPreview(designs, join(folder, name))
      expect(preview).not.toBeNull()
      expect(preview).toBe(htmlboard.componentPreview(designs, join(folder, name)))
    }
    expect(componentPreview(designs, join(designs, '01-screens', '01-dashboard.html'))).toBeNull()
  })
})

describe('what a file says about itself', () => {
  test('its head, read as htmlboard reads it', () => {
    const heads = [
      `<html><head>
        <title>Caf&eacute; &amp; Bar · Início</title>
        <meta content="The menu" name='description'>
        <meta name="htmlboard" content="width=390, height=844; category=Mobile">
        <meta name="htmlboard:label" content="claro">
        <meta name="htmlboard:variant" content="?tema=escuro · escuro">
        <meta name="htmlboard:variant" content="mode=empty">
        <meta name="htmlboard:themes" content="data-mode: light, dark">
      </head><body><meta name="htmlboard" content="skip"></body></html>`,
      `<head>
        <meta name="htmlboard:variant" content="width=390, height=844 · mobile">
        <meta name="htmlboard:variant" content="?theme=dark width=390 · dark mobile">
        <meta name="htmlboard:variant" content="height=600">
        <meta name="htmlboard:variant" content="· nothing changes">
        <meta name="htmlboard:themes" content="light dark">
      </head>`,
      '<head><meta name="htmlboard" content="skip"></head>',
      '<head><meta name="htmlboard" content="width=wide, height=-3, colour=red"></head>',
      '<!-- a piece --><div>no page</div>',
    ]
    for (const head of heads) expect(parseDesignMeta(head)).toEqual(htmlboard.parseDesignMeta(head) as ReturnType<typeof parseDesignMeta>)
    expect(parseDesignMeta(heads[0]!)).toMatchObject({ title: 'Caf&eacute; & Bar · Início', description: 'The menu', width: 390, height: 844, category: 'mobile', label: 'claro' })
  })

  test('its category, from words in its path, then from a screen size', () => {
    const cases: [string, number?, number?][] = [
      ['checkout/mobile-b.html'],
      ['ui/buttons.html'],
      ['guide.html'],
      ['card.html', 390, 844],
      ['home.html', 768, 1024],
      ['home.html', 1440, 900],
      ['page.html', 1280],
      ['page.html', 820],
      ['flyer.html', 1080, 1350],
      ['board.html', 1200, 1598],
      ['mark.html', 860, 904],
    ]
    for (const [file, width, height] of cases) expect(inferCategory(file, width, height)).toBe(htmlboard.inferCategory(file, width, height))
    expect(cases.map(([file, width, height]) => inferCategory(file, width, height))).toEqual(['mobile', 'components', null, 'mobile', 'tablet', 'desktop', 'desktop', 'tablet', null, null, null])
  })
})
