// What a story's frame does for the check that looks for what its view can't hold (routes/limits.ts): it
// says what the story has, as data, and renders the story again with changes to its args. The frame loads
// this when it's asked, so one that someone looks at doesn't carry it.

import { changed, pathText, valueAt, type Change } from '../hostile/change.ts'
import { namesOfKey } from '../hostile/copies.ts'
import { heldTo, sayHowMuch } from '../hostile/held.ts'
import { outlineOfArgs, type ArgsOutline, type StoryOutline } from '../hostile/outline.ts'
import type { Args } from '../types.ts'
import { composeStory, type ComposedStory, type ComposeInput } from './compose.ts'

/**
 * The story as data: its args, what the file's other stories set, the text the page shows, and what it's held to. Only the
 * file's main story, `main`, is looked into for more than its limits say: null for another with none to try.
 */
export function outlineOf(story: ComposedStory, { file, stories, preview }: Omit<ComposeInput, 'exportName'>, main: string, doc: Document): StoryOutline | null {
  const argsOf = (exportName: string): ArgsOutline[] => {
    try {
      return [outlineOfArgs(composeStory({ file, exportName, stories, preview }).args)]
    } catch {
      return [] // it isn't a story, or its own frame says what's wrong with it
    }
  }
  const args = outlineOfArgs(story.args)
  if (story.exportName !== main) {
    const [ofMain = {}] = argsOf(main)
    const held = heldTo({ args, others: [], main: ofMain, ...story.limits })
    return sayHowMuch(held.limits) || held.nowhere.length > 0 ? { args, others: [], shown: '', ...held } : null
  }
  const others = Object.keys(stories).flatMap((name) => (name === main ? [] : argsOf(name)))
  return { args, others, shown: shownText(doc), ...heldTo({ args, others, ...story.limits }) }
}

/** Elements whose text the page doesn't show, or shows in a control that scrolls it or that the system draws. */
const NOT_SHOWN = 'script, style, noscript, template, title, textarea, option'

/** The texts the page shows, a line for each piece. */
function shownText(doc: Document): string {
  const texts: string[] = []
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const around = node.parentElement
    const text = (node.nodeValue ?? '').replace(/\s+/g, ' ').trim()
    if (text === '' || around === null || around.closest(NOT_SHOWN) !== null || around.getClientRects().length === 0) continue
    if (getComputedStyle(around).visibility === 'visible') texts.push(text)
  }
  return texts.join('\n')
}

/** Svelte's error for a list that has two items with the same key. */
const SAME_KEY = 'each_key_duplicate'
/** What an error says is there twice: a key, as Svelte names it, or what a play looks for one of, as Testing Library does. */
const TWICE = /duplicate key `(.*)` at indexes|Found multiple elements with (?:.* and name "(.*)"|[^:]*: (.*))/
/** How many times a story renders again for its lists' copies to have keys of their own: a list of lists has a key for each. */
const MOST_KEYS = 6

/**
 * Renders the story with changes to its args: `render` does it with what makes them, and says the error that
 * stopped it. A list that grows has copies of its items, and a view can tell its items apart by a member
 * whose name doesn't say so, like a link's address, as can a play that clicks one by its label. The error then
 * says what it found twice, and the story renders again with that member's value changed in the copies too.
 * False when two items still have the same key: no app's data has that, so it says nothing of the view.
 */
export async function renderChanged(story: Args, changes: readonly Change[], render: (change: (args: Args) => Args) => Promise<string | undefined>): Promise<boolean> {
  const keys = new Map<string, Set<string>>()
  for (let round = 0; ; round++) {
    const error = (await render((args) => changed(args, changes, keys))) ?? ''
    const [, ...twice] = TWICE.exec(error) ?? []
    const key = twice.find((each) => each !== undefined)
    if (key === undefined || round === MOST_KEYS || !learnKey(keys, key, story, changes)) return !error.includes(SAME_KEY)
  }
}

/** Adds the members that hold this key, in a list that grew, to those its copies have of their own: whether there was one to add. */
function learnKey(keys: Map<string, Set<string>>, key: string, story: Args, changes: readonly Change[]): boolean {
  for (const change of changes) {
    const list = 'items' in change ? valueAt(story, change.at) : undefined
    if (!Array.isArray(list)) continue
    const path = pathText(change.at)
    const known = keys.get(path) ?? new Set()
    const names = [...namesOfKey(list, key)].filter((name) => !known.has(name))
    if (names.length === 0) continue
    keys.set(path, new Set([...known, ...names]))
    return true
  }
  return false
}
