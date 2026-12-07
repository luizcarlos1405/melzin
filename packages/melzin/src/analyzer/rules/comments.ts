// The comments that silence a finding: ESLint's own, so that one comment works in ESLint and in
// `melzin check`. They're read from the text, as they're the same in a component and in a module.
// ESLint reads the scripts' comments and eslint-plugin-svelte the markup's, each on its own: what one
// turns off the other can't turn on again.

import type { Finding } from '../types.ts'
import { placesIn } from './text.ts'

/** <!-- eslint-disable… -->, a block comment and // eslint-disable-line: the word after eslint-, and the rest. */
const COMMENT = /<!--\s*eslint-([\w-]+)([^]*?)-->|\/\*\s*eslint-([\w-]+)([^]*?)\*\/|\/\/[ \t]*eslint-([\w-]+)(.*)/g

interface Directive {
  turns: 'off' | 'on'
  markup: boolean
  /** None: every rule. */
  rules: readonly string[]
  at: number
  /** The one line it's about. None: everything after it. */
  line?: number
}

/** The findings that no comment silences. */
export function withoutSilenced(source: string, findings: readonly Finding[]): Finding[] {
  const directives = directivesIn(source)
  if (directives.length === 0) return [...findings]
  const placeOf = placesIn(source)
  return findings.filter(({ rule, start }) => {
    const { line } = placeOf(start)
    const about = directives.filter((each) => each.rules.length === 0 || each.rules.includes(`melzin/${rule}`))
    const isOff = (markup: boolean) => about.findLast((each) => each.line === undefined && each.markup === markup && each.at <= start)?.turns === 'off'
    return !about.some((each) => each.line === line) && !isOff(true) && !isOff(false)
  })
}

function directivesIn(source: string): Directive[] {
  const found: Directive[] = []
  const placeOf = placesIn(source)
  // ESLint reads none of a style's
  const text = source.replace(/<style[\s>][^]*?<\/style>/g, (style) => style.replace(/[^\n]/g, ' '))
  for (const match of text.matchAll(COMMENT)) {
    const [comment, inMarkup, markupRest, inBlock, blockRest, inLine, lineRest] = match
    const word = inMarkup ?? inBlock ?? inLine
    const markup = inMarkup !== undefined
    const rules = (markupRest ?? blockRest ?? lineRest ?? '').split(/\s-{2,}\s/)[0]!.split(/[\s,]+/).filter(Boolean)
    const at = match.index + comment.length
    if (word === 'disable-line') found.push({ turns: 'off', markup, rules, at, line: placeOf(match.index).line })
    else if (word === 'disable-next-line') found.push({ turns: 'off', markup, rules, at, line: placeOf(at).line + 1 })
    else if (inLine === undefined && word === 'enable') found.push({ turns: 'on', markup, rules, at })
    else if (inLine === undefined && word === 'disable') {
      found.push({ turns: 'off', markup, rules, at })
      // The markup's ends where a script starts
      const script = markup ? source.slice(at).search(/<script[\s>]/) : -1
      if (script >= 0) found.push({ turns: 'on', markup, rules, at: at + script })
    }
  }
  return found.sort((a, b) => a.at - b.at)
}
