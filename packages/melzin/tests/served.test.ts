// The addresses that files are served at (served.ts), and an HTML page in a direction, which loads the project's
// files by its own relative addresses where the direction has none: what's served, the page beside the current one
// on the canvas as files are saved, the pictures kept of it, and what a change touches.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { designKey } from '../src/canvas/core/pictures.ts'
import type { Board } from '../src/canvas/core/types.ts'
import { BOARD_PATH, PICTURES_PATH } from '../src/canvas/paths.ts'
import { CHANGED_PATH } from '../src/routes/paths.ts'
import { addressesOf, answeredBy, asImported, fileAddress, filesBehind, passedOn } from '../src/served.ts'
import type { MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser, makeProject, openFrame, serve, styleOf, writeIn } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const SVG = (width: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="10"></svg>\n`
/**
 * A page of the project's, with a stylesheet of the public folder's by its address from the root, and its own files by
 * theirs from it, one with a query. A browser asks for its classic script as it does for a module, as it has `crossorigin`.
 */
const LANDING = (heading: string, more = '') => `<!doctype html>
<html lang="en">
  <head>
    <title>Landing</title>
    <link rel="stylesheet" href="/site.css">
    <link rel="stylesheet" href="css/landing.css">${more}
  </head>
  <body>
    <h1>${heading}</h1>
    <p>Nothing yet</p>
    <img src="img/hero.svg" alt="">
    <script src="js/plain.js" crossorigin></script>
    <script type="module" src="./js/text.js"></script>
    <script type="module">
      import name from './js/text.js'
      document.body.dataset.name = name
    </script>
    <script type="module" src="./js/landing.js?version=1"></script>
  </body>
</html>
`
/** A module that the page names and that its script imports, which counts its runs. */
const TEXT = (text: string) => `globalThis.runs = (globalThis.runs ?? 0) + 1\nexport const text = '${text}'\nexport default 'text.js'\n`
/** A view that finds an image by its address, as the browser has it. */
const SIGN = "<script>\n  const src = new URL('./sign.svg', import.meta.url).href\n</script>\n\n<img {src} alt=\"Open\">\n"
const PROJECT = {
  'melzin.config.js': "export default { views: ['pages/**/*.html', 'src/*.svelte'], themes: false, sizes: { tablet: false, desktop: false } }\n",
  'public/site.css': 'body { margin: 0; color: rgb(1, 1, 1) }\n',
  // In a folder named as a direction's would be
  'public/explore/tokyo/cover.svg': SVG(50),
  'public/cover.svg': SVG(40),
  'pages/landing.html': LANDING('The landing'),
  // It asks for no Referer, so the server isn't told who asks for its stylesheet
  'pages/about.html': '<!doctype html>\n<meta name="referrer" content="no-referrer">\n<title>About</title>\n<link rel="stylesheet" href="css/about.css">\n<h1>About</h1>\n',
  'pages/css/about.css': "@import 'parts/heading.css';\n",
  'pages/css/landing.css': "@import 'parts/heading.css';\np { color: rgb(10, 0, 0) }\n",
  'pages/css/parts/heading.css': 'h1 { color: rgb(20, 0, 0); background: url(../../img/hero.svg) }\n',
  'pages/img/hero.svg': SVG(30),
  'pages/js/plain.js': "document.body.dataset.plain = 'yes'\n",
  'pages/js/landing.js': "import { text } from './text.js'\ndocument.querySelector('p').textContent = text\n",
  'pages/js/text.js': TEXT('From the script'),
  'pages/notes.txt': 'What the pages say\n',
  // Two pages that have the classic script as a module, in a tag and in an import
  'other/tag.html': '<!doctype html>\n<script async type=module src="../pages/js/plain.js?v=1"></script>\n<script type="module" src="../pages/js/broken.js"></script>\n',
  'other/import.html': "<!doctype html>\n<script type=\"module\">\n  import '../pages/js/plain.js'\n</script>\n",
  'src/Sign.svelte': SIGN,
  'src/sign.svg': SVG(5),
  'explore/bold/pages/landing.html': LANDING('The landing, bold', '\n    <link rel="stylesheet" href="bold.css">'),
  'explore/bold/pages/bold.css': 'h1 { letter-spacing: 7px }\n',
  'explore/bold/src/Sign.svelte': SIGN,
}
const [CURRENT, BOLD] = ['pages/landing.html', 'explore/bold/pages/landing.html']

describe('the addresses', () => {
  let root: string
  beforeAll(async () => {
    root = await makeProject({
      ...PROJECT,
      'pages/both.css': '',
      'public/pages/both.css': '',
      'pages/a b.css': '',
      'explore/bold/pages/css/landing.css': '',
      'public/explore/bold/cover.svg': '',
      'explore/100%/pages/landing.html': '',
    })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)
  const folders = () => ({ root, publicDir: join(root, 'public') })

  test("a file's is its path from the root, and Vite's own for one outside it", () => {
    expect(fileAddress('/app', '/app/src/Poll.svelte')).toBe('/src/Poll.svelte')
    expect(fileAddress('/app', '/lib/Poll.svelte')).toBe('/@fs/lib/Poll.svelte')
  })

  test("pages load a file at it, from / too when it's in the public folder, and at the same in each direction that hasn't it", () => {
    const at = (file: string) => addressesOf(join(root, file), folders(), ['bold', 'calm'])
    expect(at('pages/css/landing.css')).toEqual(['/pages/css/landing.css', '/explore/calm/pages/css/landing.css'])
    expect(at('public/site.css')).toEqual(['/public/site.css', '/site.css', '/explore/bold/public/site.css', '/explore/bold/site.css', '/explore/calm/public/site.css', '/explore/calm/site.css'])
    expect(at('explore/bold/pages/bold.css')).toEqual(['/explore/bold/pages/bold.css'])
    // As it comes, in place of the one that the direction's modules had at the project's address
    const asItComes = (file: string) => addressesOf(join(root, file), folders(), ['bold', 'calm'], true)
    expect(asItComes('explore/bold/pages/bold.css')).toEqual(['/explore/bold/pages/bold.css', '/pages/bold.css'])
    expect(asItComes('pages/css/landing.css')).toEqual(at('pages/css/landing.css'))
    expect(addressesOf('/lib/base.css', folders(), ['bold'])).toEqual(['/@fs/lib/base.css'])
    expect(addressesOf(join(root, 'public/site.css'), { root, publicDir: false }, [])).toEqual(['/public/site.css'])
  })

  test("in a direction, one that no file there answers is the project's, and any other is as asked", () => {
    const answered = (url: string) => answeredBy(url, folders())
    expect(answered('/explore/bold/pages/js/landing.js?v=1#top')).toBe('/pages/js/landing.js?v=1#top')
    expect(answered('/explore/bold/site.css')).toBe('/site.css')
    expect(answered('/explore/bold/pages/a%20b.css')).toBe('/pages/a%20b.css')
    // A file there is, out of the project
    const outside = relative(root, import.meta.path).split(sep).map(encodeURIComponent).join('%2F')
    for (const url of ['/explore/bold/pages/bold.css', '/explore/bold/pages/landing.html?melzin-story=AsDesigned', '/explore/bold/pages/nope.css', '/explore/bold/pages/', '/explore/bold', '/pages/nope.css', '/site.css', '/', '/explore/bold/%E0%A4%A', `/explore/bold/${outside}`, '/explore/bold/a%00b']) {
      expect(answered(url)).toBe(url)
    }
    expect(answeredBy('/explore/bold/site.css', { root, publicDir: false })).toBe('/explore/bold/site.css')
    // The public folder's own, in a folder named as a direction is, and as one could be, where nothing else answers
    for (const url of ['/explore/bold/cover.svg', '/explore/tokyo/cover.svg', '/explore/tokyo/site.css']) expect(answered(url)).toBe(url)
    // Vite writes a direction's name as it is in an import, where it can't be read with a bare %
    expect(answered('/explore/100%25/pages/js/landing.js')).toBe('/pages/js/landing.js')
    expect(answered('/explore/100%/pages/js/landing.js')).toBe('/explore/100%/pages/js/landing.js')
  })

  test('a module is passed on from the one that the modules importing it have from Vite, with its default export if it has one', () => {
    expect(asImported('/pages/a%20b/caf%C3%A9.js?v=1')).toBe('/pages/a b/café.js?v=1')
    // One that a browser couldn't read, written so
    for (const url of ['/pages/100%25/text.js', '/pages/a%23b.js', '/%E0%A4%A']) expect(asImported(url)).toBeUndefined()

    const names = 'export * from "/text.js"\n'
    const all = `${names}export { default } from "/text.js"\n`
    for (const code of ['', 'export const a = 1', "export { default as a } from './b.js'", '// export default 1', "const a = 'export default 1'", 'const a = (']) expect(passedOn('/text.js', 0, code)).toBe(names)
    for (const code of ['export default 1', 'const a = 1; export { a as default }', "export { default } from './b.js'", "export * as default from './b.js'"]) expect(passedOn('/text.js', 0, code)).toBe(all)
  })

  test('the files behind one are the one it comes from, and those that would take its place', () => {
    const behind = (path: string, direction?: string) => filesBehind(path, folders(), direction)
    expect(behind('pages/landing.html')).toEqual(['pages/landing.html'])
    expect(behind('site.css')).toEqual(['site.css', 'public/site.css'])
    // Vite serves the public folder's of the two
    expect(behind('pages/both.css')).toEqual(['pages/both.css', 'public/pages/both.css'])
    expect(behind('explore/bold/pages/bold.css', 'bold')).toEqual(['explore/bold/pages/bold.css'])
    expect(behind('explore/bold/pages/js/landing.js', 'bold')).toEqual(['explore/bold/pages/js/landing.js', 'public/explore/bold/pages/js/landing.js', 'pages/js/landing.js'])
    expect(behind('explore/bold/site.css', 'bold')).toEqual(['explore/bold/site.css', 'public/explore/bold/site.css', 'site.css', 'public/site.css'])
    // The public folder's own
    expect(behind('explore/tokyo/cover.svg')).toEqual(['explore/tokyo/cover.svg', 'public/explore/tokyo/cover.svg'])
    // A module that a view in a direction imports by a name, which its own would take the place of
    expect(behind('src/lib/Badge.svelte', 'bold')).toEqual(['src/lib/Badge.svelte', 'public/src/lib/Badge.svelte', 'explore/bold/src/lib/Badge.svelte'])
    expect(filesBehind('site.css', { root, publicDir: false })).toEqual(['site.css'])
    expect(filesBehind('site.css', { root: '/project/app', publicDir: '/project/public' })).toEqual(['site.css', '../public/site.css'])
  })
})

/** The board's designs, each with its file. */
const board = async (server: MelzinServer): Promise<Board> => (await fetch(new URL(BOARD_PATH, server.url))).json()

describe('a page in a direction', () => {
  let root: string
  let server: MelzinServer
  const MODULES = {
    'pages/js/both.js': "import './text.js'\nimport './text.js?v=2'\n",
    'pages/js/broken.js': 'export default (\n',
    'public/vendor.js': 'export default 1\n',
    // A direction with no page of its own
    'explore/calm/pages/notes.txt': '',
  }
  beforeAll(async () => {
    root = await makeProject({ ...PROJECT, ...MODULES })
    server = await serve('.', { root })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('is beside the current one', async () => {
    const { sections, designs } = await board(server)
    expect(sections.map((section) => [section.name, ...designs.filter((design) => design.section === section.id).map((design) => `${design.name}: ${design.ref}`)])).toEqual([
      ['pages/about', 'As Designed: pages/about.html:AsDesigned'],
      ['pages/landing', `As Designed: ${CURRENT}:AsDesigned`, `As Designed · bold: ${BOLD}:AsDesigned`],
      ['src/Sign', 'As Designed: src/Sign.svelte:AsDesigned', 'As Designed · bold: explore/bold/src/Sign.svelte:AsDesigned'],
    ])
  })

  test("has its own files, and the project's where it has none, each as it's served for the current page", async () => {
    const page = `${server.url}${BOLD}?melzin-story=AsDesigned`
    const get = async (path: string, dest: string, referer = page) => {
      const response = await fetch(new URL(path, server.url), { headers: { 'Sec-Fetch-Dest': dest, Referer: referer } })
      return [response.status, response.headers.get('Content-Type')?.split(';')[0], await response.text()]
    }
    expect(await get('/explore/bold/pages/bold.css', 'style')).toEqual([200, 'text/css', PROJECT['explore/bold/pages/bold.css']])
    // A stylesheet as written, with its @import, which the browser finds from the direction too
    expect(await get('/explore/bold/pages/css/landing.css', 'style')).toEqual([200, 'text/css', PROJECT['pages/css/landing.css']])
    expect(await get('/explore/bold/pages/css/parts/heading.css', 'style', `${server.url}explore/bold/pages/css/landing.css`)).toEqual([200, 'text/css', PROJECT['pages/css/parts/heading.css']])
    expect(await get('/explore/bold/pages/img/hero.svg', 'image')).toEqual([200, 'image/svg+xml', PROJECT['pages/img/hero.svg']])
    // A module's imports are found from its own place
    const [status, , script] = await get('/explore/bold/pages/js/landing.js', 'script')
    expect([status, script]).toEqual([200, expect.stringContaining('"/pages/js/text.js"')])
    // Another page that one links to, and its stylesheets
    const about = '/explore/bold/pages/about.html'
    expect(await get(about, 'document')).toEqual([200, 'text/html', PROJECT['pages/about.html']])
    expect(await get('/explore/bold/pages/css/landing.css', 'style', new URL(about, server.url).href)).toEqual([200, 'text/css', PROJECT['pages/css/landing.css']])
    expect((await get('/explore/bold/pages/nope.css', 'style'))[0]).toBe(404)
    // The public folder's own, which isn't a direction's
    expect(await get('/explore/tokyo/cover.svg', 'image')).toEqual([200, 'image/svg+xml', PROJECT['public/explore/tokyo/cover.svg']])
  })

  test('a module it asks for is passed on from the address that the modules importing it have, so that it runs once', async () => {
    type Answer = [number, string]
    const get = async (path: string, mode = 'cors', dest = 'script', page = BOLD): Promise<Answer> => {
      const response = await fetch(new URL(path, server.url), { headers: { 'Sec-Fetch-Dest': dest, 'Sec-Fetch-Mode': mode, Referer: `${server.url}${page}` } })
      return [response.status, await response.text()]
    }
    const from = (address: string): Answer => [200, `export * from "${address}"\nexport { default } from "${address}"\n`]
    const itself: Answer = [200, expect.stringContaining('globalThis.runs')]
    expect(await get('/explore/bold/pages/js/text.js')).toEqual(from('/pages/js/text.js'))
    expect(await get('/pages/js/text.js')).toEqual(itself)
    // A classic script, and a fetch(), have it as it is
    expect(await get('/explore/bold/pages/js/text.js', 'no-cors')).toEqual(itself)
    expect(await get('/explore/bold/pages/js/text.js', 'cors', 'empty')).toEqual(itself)
    // So has one with `crossorigin`, which a browser asks for as it does for a module, whether its page names it or a
    // script adds it: it imports and exports nothing, and no tag or import of its page has it as a module
    for (const page of [CURRENT, 'other/none.html']) {
      expect(await get('/explore/calm/pages/js/plain.js', 'cors', 'script', `explore/calm/${page}`)).toEqual([200, expect.stringContaining('dataset.plain')])
    }
    for (const [page, address] of [['other/tag.html', '/pages/js/plain.js?v=1'], ['other/import.html', '/pages/js/plain.js']] as const) {
      expect(await get(`/explore/calm${address}`, 'cors', 'script', `explore/calm/${page}`)).toEqual([200, `export * from "${address}"\n`])
    }
    // One that fails says why at its own address
    expect(await get('/explore/calm/pages/js/broken.js', 'cors', 'script', 'explore/calm/other/tag.html')).toEqual([200, 'export * from "/pages/js/broken.js"\n'])
    expect((await get('/pages/js/broken.js'))[0]).toBe(500)
    expect((await get('/explore/calm/pages/js/broken.js', 'cors', 'script', `explore/calm/${CURRENT}`))[0]).toBe(500)
    expect((await get('/explore/bold/pages/js/nope.js'))[0]).toBe(404)
    // No module imports one of the public folder, which Vite serves as it is
    expect(await get('/explore/bold/vendor.js')).toEqual([200, MODULES['public/vendor.js']])

    // Once it's saved, Vite has another address for it in the modules that import it
    const imported = async () => [...(await get('/pages/js/both.js', 'no-cors'))[1].matchAll(/import "([^"]+)"/g)].map(([, address]) => address!)
    expect(await imported()).toEqual(['/pages/js/text.js', '/pages/js/text.js?v=2'])
    await writeFile(join(root, 'pages/js/text.js'), TEXT('Saved'))
    const [plain, versioned] = await eventually(async () => {
      const addresses = await imported()
      expect(addresses).toEqual([expect.stringContaining('/text.js?t='), expect.stringContaining('/text.js?t=')])
      return addresses as [string, string]
    })
    expect(await get('/pages/js/text.js')).toEqual(from(plain))
    expect(await get('/explore/bold/pages/js/text.js?v=2')).toEqual(from(versioned))
    expect(await get(plain)).toEqual(itself)
    // And for a frame's own, which Melzin writes, and which no module imports
    const { client } = server.vite.environments
    const own = '/@melzin/frame.js?file=none'
    await get(own)
    await client.reloadModule((await client.moduleGraph.getModuleByUrl(own))!)
    expect(await get(own)).toEqual([200, expect.stringContaining("none isn't a story file")])
  })

  test('a change to a file touches the pages that load it', async () => {
    const touched = async (file: string) => {
      const response = await fetch(new URL(CHANGED_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: [join(root, file)] }) })
      const { all, storyFiles } = await response.json()
      expect(all).toBeNull()
      return storyFiles
    }
    const about = 'pages/about.html'
    expect(await touched(CURRENT)).toEqual([CURRENT])
    expect(await touched(BOLD)).toEqual([BOLD])
    expect(await touched('explore/bold/pages/bold.css')).toEqual([BOLD])
    // Any file in a page's folder can be one it loads
    for (const file of ['pages/css/landing.css', 'pages/js/text.js', 'pages/img/hero.svg', 'pages/notes.txt']) expect(await touched(file)).toEqual([BOLD, about, CURRENT])
    // One a view loads by an address, which the project's answers while the direction has none
    expect(await touched('src/sign.svg')).toEqual(['explore/bold/src/Sign.svelte', 'src/Sign.svelte'])
    expect(await touched('src/Sign.svelte')).toEqual(['src/Sign.svelte'])
  })
})

describe('a page in a direction that loads files outside its folder', () => {
  let root: string
  let server: MelzinServer
  beforeAll(async () => {
    const page = (link: string) => `<!doctype html>\n<title>Home</title>\n<link rel="stylesheet" href="${link}">\n<h1>Home</h1>\n`
    root = await makeProject({
      'melzin.config.js': "export default { views: ['pages/**/*.html'], themes: false }\n",
      'pages/home.html': page('../shared/home.css'),
      'pages/other.html': page('../shared/other.css'),
      'shared/home.css': "@import 'tokens.css';\nh1 { color: red }\n",
      'shared/other.css': 'h1 { color: blue }\n',
      'shared/tokens.css': ':root { --space: 4px }\n',
      'explore/bold/pages/home.html': page('../shared/home.css'),
      'explore/calm/pages/home.html': page('../shared/home.css'),
      // Its own of a part of the project's stylesheet, which the browser asks for from the direction
      'explore/calm/shared/tokens.css': ':root { --space: 8px }\n',
    })
    server = await serve('.', { root })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test("is touched by a change to its own, or to the project's where it has none, at any depth", async () => {
    const touched = async (file: string) => {
      const response = await fetch(new URL(CHANGED_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: [join(root, file)] }) })
      const { all, storyFiles } = await response.json()
      expect(all).toBeNull()
      return storyFiles
    }
    const [bold, calm, home] = ['explore/bold/pages/home.html', 'explore/calm/pages/home.html', 'pages/home.html']
    expect(await touched('shared/home.css')).toEqual([bold, calm, home])
    expect(await touched('shared/tokens.css')).toEqual([bold, home])
    expect(await touched('explore/calm/shared/tokens.css')).toEqual([calm])
    expect(await touched('shared/other.css')).toEqual(['pages/other.html'])
    await mkdir(join(root, 'explore/bold/shared'))
    await writeFile(join(root, 'explore/bold/shared/home.css'), "@import 'tokens.css';\nh1 { color: green }\n")
    expect(await touched('explore/bold/shared/home.css')).toEqual([bold])
    expect(await touched('shared/home.css')).toEqual([calm, home])
  })
})

describe("a page in a direction of a folder that `html` names, once `views` names the page", () => {
  let root: string
  let server: MelzinServer
  const PAGE = '<!doctype html>\n<title>Home</title>\n<div id="header"></div>\n<script type="module" src="parts.js"></script>\n'
  /** As htmlboard's components.js, which needs the folder's address as it's written. */
  const PARTS = (name: string) => `export const ${name} = new URL('components/', import.meta.url)\n`
  const FILES = {
    'design/home.html': PAGE,
    'design/parts.js': PARTS('current'),
    'design/components/x-header.html': '<header>Home</header>\n',
    'design/components/x-footer.html': '<footer>Home</footer>\n',
    'explore/bold/design/home.html': PAGE,
    'explore/bold/design/parts.js': PARTS('bold'),
    'explore/bold/design/components/x-header.html': '<header>Home, bold</header>\n',
    'explore/bold/notes.html': '<p>Out of the folder</p>\n',
    // One that `html` names itself
    'explore/calm/design/components/x-header.html': '<header>Home, calm</header>\n',
  }
  beforeAll(async () => {
    root = await makeProject({ 'melzin.config.js': "export default { html: ['design', 'explore/calm/design'], views: ['design/home.html'] }\n", ...FILES })
    server = await serve('.', { root })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('has its own parts as the folder has them in place: as written, and each component on its own', async () => {
    expect((await board(server)).designs.map((design) => design.ref)).toContain('explore/bold/design/home.html:AsDesigned')
    const get = async (path: string, dest = 'empty') => {
      const response = await fetch(new URL(path, server.url), { headers: { 'Sec-Fetch-Dest': dest } })
      return [response.status, await response.text()]
    }
    expect(await get('/explore/bold/design/components/x-header.html')).toEqual([200, FILES['explore/bold/design/components/x-header.html']])
    expect(await get('/explore/bold/design/components/x-footer.html')).toEqual([200, FILES['design/components/x-footer.html']])
    expect(await get('/explore/bold/design/parts.js', 'script')).toEqual([200, FILES['explore/bold/design/parts.js']])
    expect((await get('/explore/bold/notes.html'))[0]).toBe(404)
    expect(await get('/explore/calm/design/components/x-header.html?preview')).toEqual([200, expect.stringContaining('<title>&lt;x-header&gt;</title>')])
  })

  test("has no file from outside the project, though the way there ends like the folder's", async () => {
    const folder = await makeProject({ 'app/melzin.config.js': "export default { html: 'design' }\n", 'app/design/home.html': PAGE, 'app/explore/bold/design/home.html': PAGE })
    const app = join(folder, 'app')
    const own = await serve('.', { root: app })
    try {
      // From the root, `up` leads into the folder. From the direction, two folders further in, it ends one above the root
      const up = `../../../${relative(join(app, '../../..'), app).split(sep).join('/')}/design/other.html`
      await writeIn(folder, up.replaceAll('../', ''), "<p>Not the project's</p>\n")
      const response = await fetch(new URL(`/explore/bold/${encodeURIComponent(up)}`, own.url))
      expect([response.status, await response.text()]).toEqual([404, expect.not.stringContaining("Not the project's")])
    } finally {
      await own.close()
      await rm(folder, { recursive: true, force: true })
    }
  })
})

describe('the pictures kept', () => {
  let root: string
  let server: MelzinServer
  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await serve('.', { root })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const ASK = { scheme: 'dark', scale: 0.25, scrollbars: 'overlay' }
  /** Keeps a picture of the design of a file, whose page loaded these addresses, as the browser that made it says. Gives what says whether it's still as the files are. */
  const keep = async (file: string, urls: string[], from = server) => {
    const { designs } = await board(from)
    const design = designKey(designs.find((each) => each.ref === `${file}:AsDesigned`)!)
    const picture = { design, ...ASK, height: 100, files: urls.map((url) => new URL(url, from.url).href), since: Date.now() + 1000, type: 'image/png', image: 'iVBORw0KGgo=' }
    expect((await fetch(new URL(PICTURES_PATH, from.url), { method: 'POST', body: JSON.stringify(picture) })).status).toBe(204)
    return async () => {
      const asked = new URLSearchParams({ scheme: ASK.scheme, scale: String(ASK.scale), scrollbars: ASK.scrollbars })
      const { pictures } = (await (await fetch(new URL(`${PICTURES_PATH}?${asked}`, from.url))).json()) as { pictures: Record<string, { fresh: boolean }> }
      return pictures[design]?.fresh
    }
  }
  const write = (file: string, content: string) => writeIn(root, file, content)

  test('are out of date once a file of the public folder that the page loaded by its address changes, or comes', async () => {
    let isFresh = await keep(CURRENT, ['/site.css', '/late.css'])
    expect(await isFresh()).toBe(true)
    await write('public/other.css', 'p { margin: 0 }\n')
    expect(await isFresh()).toBe(true)
    await write('public/site.css', 'body { margin: 1px }\n')
    expect(await isFresh()).toBe(false)
    isFresh = await keep(CURRENT, ['/site.css', '/late.css'])
    expect(await isFresh()).toBe(true)
    await write('public/late.css', 'p { color: red }\n')
    expect(await isFresh()).toBe(false)
  })

  test('also of one outside the root', async () => {
    const folder = await makeProject({ 'app/melzin.config.js': "export default { views: ['*.html'], publicDir: '../public' }\n", 'app/page.html': '<!doctype html>\n<title>Page</title>\n', 'public/site.css': '' })
    const app = await serve('.', { root: join(folder, 'app') })
    try {
      const isFresh = await keep('page.html', ['/site.css'], app)
      expect(await isFresh()).toBe(true)
      await writeFile(join(folder, 'public/site.css'), 'body { margin: 1px }\n')
      expect(await isFresh()).toBe(false)
    } finally {
      await app.close()
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("those of a page in a direction, once the project's file that answered for it changes, or the direction has its own", async () => {
    const urls = ['/explore/bold/pages/css/landing.css', '/explore/bold/pages/img/hero.svg']
    let isFresh = await keep(BOLD, urls)
    expect(await isFresh()).toBe(true)
    await write('pages/css/landing.css', 'p { color: red }\n')
    expect(await isFresh()).toBe(false)
    isFresh = await keep(BOLD, urls)
    expect(await isFresh()).toBe(true)
    await write('explore/bold/pages/css/landing.css', 'p { color: blue }\n')
    expect(await isFresh()).toBe(false)
    // Then the project's is of no matter
    isFresh = await keep(BOLD, urls)
    await write('pages/css/landing.css', 'p { color: green }\n')
    expect(await isFresh()).toBe(true)
    await rm(join(root, 'explore/bold/pages/css/landing.css'))
    expect(await isFresh()).toBe(false)
  })

  test("those of a view in a direction, once the direction has its own of a part it found in the project", async () => {
    const isFresh = await keep('explore/bold/src/Sign.svelte', ['/explore/bold/src/Sign.svelte', '/src/lib/Badge.svelte'])
    expect(await isFresh()).toBe(true)
    await write('explore/bold/src/lib/Badge.svelte', '<b>Bold</b>\n')
    expect(await isFresh()).toBe(false)
  })
})

describe.skipIf(BROWSER_PATH === undefined)('in a browser', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let canvas: Page
  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await serve('.', { root })
    browser = await launchBrowser()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** What a page shows that comes from each kind of file. */
  const shown = async (page: Page, file: string) => {
    await openFrame(page, server, file, 'AsDesigned')
    await eventually(async () => expect(await page.textContent('p')).toBe('From the script'))
    return {
      heading: [await page.textContent('h1'), await styleOf(page, 'h1', 'color'), await styleOf(page, 'h1', 'letter-spacing'), (await styleOf(page, 'h1', 'background-image'))?.replace(server.url, '/')],
      text: await styleOf(page, 'p', 'color'),
      margin: await styleOf(page, 'body', 'margin-top'),
      image: await page.evaluate(() => document.querySelector('img')!.naturalWidth),
      plain: await page.evaluate(() => document.body.dataset.plain),
      module: await page.evaluate(() => [document.body.dataset.name, (globalThis as { runs?: number }).runs]),
      random: await page.evaluate(() => Math.random()),
    }
  }

  test("a page in a direction shows with the project's files where it has none, and once they're in place, as it did", async () => {
    const page = await browser.newPage()
    const alike = { text: 'rgb(10, 0, 0)', margin: '0px', image: 30, plain: 'yes', module: ['text.js', 1] }
    const current = await shown(page, CURRENT)
    expect(current).toMatchObject({ ...alike, heading: ['The landing', 'rgb(20, 0, 0)', 'normal', 'url("/pages/img/hero.svg")'] })
    const bold = await shown(page, BOLD)
    expect(bold).toMatchObject({ ...alike, heading: ['The landing, bold', 'rgb(20, 0, 0)', '7px', 'url("/explore/bold/pages/img/hero.svg")'] })
    // The same randomness, so what they draw with it differs by the design alone
    expect(bold.random).toBe(current.random)

    // A view's address of a file is found so too
    await openFrame(page, server, 'explore/bold/src/Sign.svelte', 'AsDesigned')
    await eventually(async () => expect(await page.evaluate(() => document.querySelector('img')!.naturalWidth)).toBe(5))

    const moves = [
      ['explore/bold/pages/landing.html', 'pages/landing.html'],
      ['explore/bold/pages/bold.css', 'pages/bold.css'],
    ] as const
    await page.goto('about:blank') // which would load again as its files go
    for (const [from, to] of moves) await rename(join(root, from), join(root, to))
    await eventually(async () => expect((await board(server)).designs.map((design) => design.ref)).not.toContain(`${BOLD}:AsDesigned`))
    expect(await shown(page, CURRENT)).toEqual({ ...bold, heading: [...bold.heading.slice(0, 3), 'url("/pages/img/hero.svg")'] })
    await page.goto('about:blank')
    for (const [from, to] of moves) await rename(join(root, to), join(root, from))
    await writeFile(join(root, CURRENT), PROJECT[CURRENT as 'pages/landing.html'])
    await eventually(async () => expect((await board(server)).designs.map((design) => design.ref)).toContain(`${BOLD}:AsDesigned`))
    await page.close()
  })

  test("on the canvas, a page in a direction loads again as the project's file it uses is saved, until it has its own, and once that goes", async () => {
    canvas = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage()
    await canvas.goto(server.url)
    const frame = (name: string) => canvas.frameLocator(`iframe[title="${name}"][src*="landing.html"]`)
    const colors = () => Promise.all(['As Designed', 'As Designed · bold'].map((name) => frame(name).locator('p').evaluate((p) => getComputedStyle(p).color)))
    await eventually(async () => expect(await colors()).toEqual(['rgb(10, 0, 0)', 'rgb(10, 0, 0)']))
    const write = (file: string, content: string) => writeIn(root, file, content)
    const save = (file: string, red: number) => write(file, `p { color: rgb(${red}, 0, 0) }\n`)
    await save('pages/css/landing.css', 11)
    await eventually(async () => expect(await colors()).toEqual(['rgb(11, 0, 0)', 'rgb(11, 0, 0)']))
    await save('explore/bold/pages/css/landing.css', 12)
    await eventually(async () => expect(await colors()).toEqual(['rgb(11, 0, 0)', 'rgb(12, 0, 0)']))

    // Its own, so a save of the project's leaves its page as it is
    await canvas.evaluate(() => {
      for (const iframe of document.querySelectorAll('iframe')) Object.assign(iframe.contentWindow!, { marker: true })
    })
    await save('pages/css/landing.css', 13)
    await eventually(async () => expect(await colors()).toEqual(['rgb(13, 0, 0)', 'rgb(12, 0, 0)']))
    const kept = await canvas.evaluate(() => [...document.querySelectorAll('iframe')].filter((iframe) => 'marker' in iframe.contentWindow!).map((iframe) => new URL(iframe.src).searchParams.get('file') ?? new URL(iframe.src).pathname))
    expect(kept.toSorted()).toEqual(['/explore/bold/pages/landing.html', '/pages/about.html', 'explore/bold/src/Sign.svelte', 'src/Sign.svelte'])

    await rm(join(root, 'explore/bold/pages/css/landing.css'))
    await eventually(async () => expect(await colors()).toEqual(['rgb(13, 0, 0)', 'rgb(13, 0, 0)']))

    // A page loads again at a save of what its stylesheet @imports, also one whose stylesheet is asked for with no Referer
    const about = canvas.frameLocator('iframe[src^="/pages/about.html"]').locator('h1')
    await write('pages/css/parts/heading.css', 'h1 { color: rgb(21, 0, 0) }\n')
    await eventually(async () => expect(await about.evaluate((h1) => getComputedStyle(h1).color)).toBe('rgb(21, 0, 0)'))

    // Its own module loads the project's at the project's address, until the direction has that one too. Each runs
    // once, though the page names it by another address, and a save adds to the one it's imported at
    const script = (name: string) => frame(name).locator('p').evaluate((p) => [p.textContent, (globalThis as { runs?: number }).runs])
    await write('explore/bold/pages/js/landing.js', "import { text } from './text.js'\ndocument.querySelector('p').textContent = `${text}, bold`\n")
    await eventually(async () => expect(await script('As Designed · bold')).toEqual(['From the script, bold', 1]))
    await write('pages/js/text.js', TEXT('Saved'))
    await eventually(async () => expect(await Promise.all(['As Designed', 'As Designed · bold'].map(script))).toEqual([['Saved', 1], ['Saved, bold', 1]]))
    await write('explore/bold/pages/js/text.js', TEXT('From its own'))
    await eventually(async () => expect(await script('As Designed · bold')).toEqual(['From its own, bold', 1]))

    // A module that imports a file that's yet to come fails, so the page doesn't ask for that one
    await write('pages/js/landing.js', "import './parts/late.js'\n")
    await eventually(async () => expect(await script('As Designed')).toEqual(['Nothing yet', 1]))
    await write('pages/js/parts/late.js', "document.querySelector('p').textContent = 'Late'\n")
    await eventually(async () => expect(await script('As Designed')).toEqual(['Late', 1]))

    // Nor does a direction's, which has the project's module at an address of the direction's: the server can't tell that
    // it's a module, and pass on the one at the project's, when a <base> says where the page's files are
    const BASED = '<!doctype html>\n<title>Based</title>\n<base href="../">\n<p>Nothing yet</p>\n<script type="module" src="js/based.js"></script>\n'
    for (const file of ['pages/js/based.js', 'pages/deep/based.html', 'explore/bold/pages/deep/based.html']) await write(file, file.endsWith('.js') ? "import './parts/based.js'\n" : BASED)
    const based = () => Promise.all(['/pages', '/explore/bold/pages'].map((folder) => canvas.frameLocator(`iframe[src^="${folder}/deep/based.html"]`).locator('p').textContent()))
    await eventually(async () => expect(await based()).toEqual(['Nothing yet', 'Nothing yet']))
    await write('pages/js/parts/based.js', "document.querySelector('p').textContent = 'Late'\n")
    await eventually(async () => expect(await based()).toEqual(['Late', 'Late']))
  })
})
