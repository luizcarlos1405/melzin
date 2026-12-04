// Where `melzin shot` saves a PNG when it isn't told (commands/shot-path.ts): in Melzin's cache in the
// project, named after what it shows.

import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { shotName, shotsFolder } from '../src/commands/shot-path.ts'

test("the shots go in Melzin's cache in the project", () => {
  expect(shotsFolder('/home/someone/poll')).toBe(join('/home/someone/poll', 'node_modules', '.cache', 'melzin', 'shots'))
})

test("a story's shot is named after its id, its size and its theme", () => {
  expect(shotName({ name: 'src-poll--as-designed', size: 'mobile' })).toBe('src-poll--as-designed.mobile.png')
  expect(shotName({ name: 'src-poll--as-designed', size: 'mobile', theme: 'dark' })).toBe('src-poll--as-designed.mobile.dark.png')
})

test("an element's shot adds its selector, and an HTML design's is named after its file", () => {
  const poll = { name: 'src-poll--as-designed', size: 'mobile' }
  expect(shotName({ ...poll, selector: '.option' })).toBe('src-poll--as-designed--option.mobile.png')
  expect(shotName({ ...poll, selector: 'li.option:nth-child(2) button' })).toBe('src-poll--as-designed--li-option-nth-child-2-button.mobile.png')
  expect(shotName({ ...poll, selector: '*' })).toBe('src-poll--as-designed--element.mobile.png')
  expect(shotName({ name: 'design/pages/about us.html' })).toBe('design-pages-about-us.png')
})

test('odd names make safe files', () => {
  expect(shotName({ name: 'Src/Café--Menu', theme: 'High contrast' })).toBe('src-cafe--menu.high-contrast.png')
  expect(shotName({ name: '' })).toBe('design.png')
})
