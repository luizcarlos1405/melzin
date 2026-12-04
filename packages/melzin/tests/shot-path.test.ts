// Where `melzin shot` saves a PNG when it isn't told (commands/shot-path.ts): in the system's
// temporary files, in a folder of the user's and one for the project, named after what it shows.

import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { shotPath } from '../src/commands/shot-path.ts'

const ROOT = '/home/someone/poll'
const hashOf = (root: string) => createHash('sha1').update(root).digest('hex').slice(0, 6)
const PLACE = { tmp: '/tmp', user: 'someone', project: 'poll', root: ROOT }
const FOLDER = join('/tmp', 'melzin-shots-someone', `poll-${hashOf(ROOT)}`)

test("a story's shot is named after its id, its size and its theme", () => {
  expect(shotPath({ ...PLACE, name: 'src-poll--as-designed', size: 'mobile' })).toBe(join(FOLDER, 'src-poll--as-designed.mobile.png'))
  expect(shotPath({ ...PLACE, name: 'src-poll--as-designed', size: 'mobile', theme: 'dark' })).toBe(join(FOLDER, 'src-poll--as-designed.mobile.dark.png'))
})

test("an element's shot adds its selector, and an HTML design's is named after its file", () => {
  const poll = { ...PLACE, name: 'src-poll--as-designed', size: 'mobile' }
  expect(shotPath({ ...poll, selector: '.option' })).toBe(join(FOLDER, 'src-poll--as-designed--option.mobile.png'))
  expect(shotPath({ ...poll, selector: 'li.option:nth-child(2) button' })).toBe(join(FOLDER, 'src-poll--as-designed--li-option-nth-child-2-button.mobile.png'))
  expect(shotPath({ ...poll, selector: '*' })).toBe(join(FOLDER, 'src-poll--as-designed--element.mobile.png'))
  expect(shotPath({ ...PLACE, name: 'design/pages/about us.html' })).toBe(join(FOLDER, 'design-pages-about-us.png'))
})

test("two projects of the same name keep their shots apart, and odd names make safe files", () => {
  const elsewhere = shotPath({ ...PLACE, root: '/srv/poll', name: 'src-poll--as-designed' })
  expect(elsewhere).toBe(join('/tmp', 'melzin-shots-someone', `poll-${hashOf('/srv/poll')}`, 'src-poll--as-designed.png'))
  expect(hashOf('/srv/poll')).not.toBe(hashOf(ROOT))
  expect(shotPath({ tmp: '/tmp', user: 'Zoë Doe', project: 'Café App', root: ROOT, name: 'Src/Café--Menu', theme: 'High contrast' })).toBe(
    join('/tmp', 'melzin-shots-zoe-doe', `cafe-app-${hashOf(ROOT)}`, 'src-cafe--menu.high-contrast.png'),
  )
  expect(shotPath({ tmp: '/tmp', user: '', project: '', root: ROOT, name: '' })).toBe(join('/tmp', 'melzin-shots-user', `project-${hashOf(ROOT)}`, 'design.png'))
})
