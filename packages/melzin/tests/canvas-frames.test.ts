// What the canvas asks of the designs' frames for the panel (client/frames.ts): when, and what it makes of the
// answers. The frames here are made up; panel.test.ts and arg-controls.test.ts have real ones, in a browser.

import { describe, expect, test } from 'bun:test'
import { askingOffers, writeEdits } from '../src/canvas/client/frames.ts'
import type { Offers } from '../src/canvas/core/panel.ts'

const frameOf = (page: object | null) => ({ contentWindow: page === null ? null : { __melzin: page } }) as unknown as HTMLIFrameElement

/** The page of a story whose view takes a prop of this name, in São Paulo's time zone, and how many times it was asked. */
function storyPage(prop: string) {
  const page = {
    render: 1,
    asked: 0,
    timeZone: 'America/Sao_Paulo' as unknown,
    takes: async () => {
      page.asked += 1
      return { props: { [prop]: { shape: { is: 'text' } } }, keys: [{ list: 'rows', by: ['id', 3] }, 'id'] }
    },
    tries: async () => [{ label: 'Long texts', edits: { [prop]: 'Lunch? Lunch?' } }],
  }
  return page
}
const offersOf = (prop: string): Offers => ({ takes: { [prop]: { shape: { is: 'text' } } }, keys: [{ list: 'rows', by: ['id'] }], timeZone: 'America/Sao_Paulo', tries: [{ label: 'Long texts', edits: { [prop]: 'Lunch? Lunch?' } }] })

/** What was heard once these frames were asked, one after the other, and each could answer. */
async function heardFrom(ask: ReturnType<typeof askingOffers>, ...frames: HTMLIFrameElement[]): Promise<Offers[]> {
  const heard: Offers[] = []
  for (const frame of frames) ask(frame, (offers) => heard.push(offers))
  await new Promise((done) => setTimeout(done))
  return heard
}

describe('what a frame offers the panel', () => {
  test('is asked once for each time its story renders', async () => {
    const ask = askingOffers()
    const page = storyPage('title')
    expect(await heardFrom(ask, frameOf(page), frameOf(page))).toEqual([offersOf('title')])
    expect(await heardFrom(ask, frameOf(page))).toEqual([])
    page.render = 2 // after a save
    expect(await heardFrom(ask, frameOf(page))).toEqual([offersOf('title')])
    expect(page.asked).toBe(2)
  })

  test('is asked again when it may be another, though its story is the same', async () => {
    const ask = askingOffers()
    const page = storyPage('title')
    const heard: Offers[] = []
    // A file saved before it could answer: only the last answer counts
    for (const again of [false, true]) ask(frameOf(page), (offers) => heard.push(offers), again)
    await new Promise((done) => setTimeout(done))
    expect([page.asked, heard]).toEqual([2, [offersOf('title')]])
  })

  test('is what the last one asked says: another that answers late is asked again', async () => {
    const ask = askingOffers()
    const [first, second] = [frameOf(storyPage('title')), frameOf(storyPage('note'))]
    expect(await heardFrom(ask, first, second)).toEqual([offersOf('note')])
    expect(await heardFrom(ask, first)).toEqual([offersOf('title')])
  })

  test("is nothing for a page, or for one the canvas can't read, and as much as it can say when some of it fails", async () => {
    const otherSite = Object.defineProperty({}, 'contentWindow', { get: () => { throw new Error('Another site’s') } }) as HTMLIFrameElement
    expect(await heardFrom(askingOffers(), frameOf(null), frameOf({ events: [] }), otherSite)).toEqual([])
    const fails = () => { throw new Error('No types') }
    expect(await heardFrom(askingOffers(), frameOf({ ...storyPage('title'), takes: fails }))).toEqual([{ ...offersOf('title'), takes: null, keys: [] }])
    expect(await heardFrom(askingOffers(), frameOf({ takes: async () => null }))).toEqual([{ takes: null, keys: [], timeZone: undefined, tries: [] }])
    expect(await heardFrom(askingOffers(), frameOf({ ...storyPage('title'), timeZone: 'Mars/Olympus' }))).toEqual([{ ...offersOf('title'), timeZone: undefined }])
  })
})

test("the edits are written on a frame's <iframe>, and the same ones only when they're to be set again", () => {
  const written: string[] = []
  const attributes = new Map<string, string>()
  const iframe = {
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute(name: string, value: string) {
      written.push(`${name}=${value}`)
      attributes.set(name, value)
    },
    removeAttribute: (name: string) => attributes.delete(name),
  } as unknown as HTMLIFrameElement
  writeEdits(iframe, { args: '{"open":true}', without: '["note"]' })
  expect(Object.fromEntries(attributes)).toEqual({ 'data-args': '{"open":true}', 'data-without': '["note"]' })
  writeEdits(iframe, { args: '{"open":true}', without: '["note"]' })
  expect(written).toHaveLength(2)
  writeEdits(iframe, { args: '{"open":true}' }, true)
  expect(written).toEqual(['data-args={"open":true}', 'data-without=["note"]', 'data-args={"open":true}'])
  expect([...attributes.keys()]).toEqual(['data-args'])
  writeEdits(iframe, {})
  expect(attributes.size).toBe(0)
})
