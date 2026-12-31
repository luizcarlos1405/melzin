// Where `melzin shot` saves a PNG when it isn't told (commands/shot-path.ts): in Melzin's cache in the
// project, named after what it shows.

import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { shotName, shotNames, shotsFolder } from '../src/commands/shot-path.ts'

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

test("a name that loses part of itself ends in a few letters of its own, so no two stories' shots share a file", () => {
  const long = `src-${'components-'.repeat(8)}card`
  const names = [`${long}--as-designed`, `${long}--closed`, 'src-кнопка--default', 'src-форма--default'].map((name) => shotName({ name, size: 'mobile' }))
  expect(new Set(names).size).toBe(4)
  for (const name of names) {
    expect(name).toMatch(/^src-[a-z0-9-]+\.mobile\.png$/)
    expect(name.length).toBeLessThanOrEqual(80 + '.mobile.png'.length)
  }
  // The same story's is the same each time
  expect(shotName({ name: `${long}--closed`, size: 'mobile' })).toBe(names[1]!)
  // Sizes too
  expect(shotName({ name: 'a--b', size: 'малый' })).not.toBe(shotName({ name: 'a--b', size: 'большой' }))
})

test('odd names make safe files', () => {
  expect(shotName({ name: 'Src/Café--Menu', theme: 'High contrast' })).toBe('src-cafe--menu.high-contrast.png')
  expect(shotName({ name: '' })).toBe('design.png')
})

test('the shots of one call each have a file: a name that another has gets a number, the same each time', () => {
  const shots = [
    { name: 'src-família--avó', size: 'mobile' },
    { name: 'src-família--avó', size: 'desktop' },
    { name: 'src-família--avô', size: 'mobile' },
    { name: 'designs/a-b.html' },
    { name: 'designs/a-b-2.html' },
    { name: 'designs/a b.html' },
    { name: 'designs/a/b.html' },
  ]
  const names = ['src-familia--avo.mobile.png', 'src-familia--avo.desktop.png', 'src-familia--avo-2.mobile.png', 'designs-a-b.png', 'designs-a-b-2.png', 'designs-a-b-3.png', 'designs-a-b-4.png']
  expect(shotNames(shots)).toEqual(names)
  expect(shotNames(shots)).toEqual(names)
})
