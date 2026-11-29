import { describe, expect, test } from 'bun:test'
import { autoTitle, isExportStory, sanitize, storyNameFromExport, toId } from '../src/csf.ts'

describe('isExportStory', () => {
  test('every named export is a story, except default and __-prefixed ones', () => {
    expect(isExportStory('AsDesigned', {})).toBe(true)
    expect(isExportStory('default', {})).toBe(false)
    expect(isExportStory('__namedExportsOrder', {})).toBe(false)
  })

  test('includeStories and excludeStories take names or a pattern', () => {
    expect(isExportStory('sampleData', { excludeStories: ['sampleData'] })).toBe(false)
    expect(isExportStory('Typical', { excludeStories: ['sampleData'] })).toBe(true)
    expect(isExportStory('pollData', { excludeStories: /.*Data$/ })).toBe(false)
    expect(isExportStory('Typical', { includeStories: /^[A-Z]/ })).toBe(true)
    expect(isExportStory('helper', { includeStories: /^[A-Z]/ })).toBe(false)
  })

  test('a global pattern matches the same way every time', () => {
    const filter = { excludeStories: /Data$/g }
    expect([isExportStory('aData', filter), isExportStory('bData', filter), isExportStory('aData', filter)]).toEqual([false, false, false])
  })
})

describe('story names and ids, as Storybook makes them', () => {
  test.each([
    ['AsDesigned', 'As Designed'],
    ['LongName', 'Long Name'],
    ['empty', 'Empty'],
    ['HTMLContent', 'HTML Content'],
    ['manyItems2', 'Many Items 2'],
    ['with_underscores', 'With Underscores'],
  ])('%s is "%s"', (exportName, name) => {
    expect(storyNameFromExport(exportName)).toBe(name)
  })

  test('ids are the title and the story name, sanitized', () => {
    expect(toId('components/Poll', 'AsDesigned')).toBe('components-poll--as-designed')
    expect(toId('Design system/Badge', 'Default')).toBe('design-system-badge--default')
    expect(sanitize('  Hello, World!  ')).toBe('hello-world')
  })
})

describe('autoTitle', () => {
  test('is the path without .stories.ts', () => {
    expect(autoTitle('src/lib/Poll.stories.ts')).toBe('src/lib/Poll')
    expect(autoTitle('Poll.stories.js')).toBe('Poll')
  })

  test('drops a file name that repeats its folder, or is index', () => {
    expect(autoTitle('src/Poll/Poll.stories.ts')).toBe('src/Poll')
    expect(autoTitle('src/Poll/index.stories.ts')).toBe('src/Poll')
  })
})
