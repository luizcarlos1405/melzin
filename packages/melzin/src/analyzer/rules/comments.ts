// The comments that silence a finding: ESLint's own, so that one comment works in ESLint and in
// `melzin check`. They're read from the text, as they're the same in a component and in a module.

import type { Finding } from '../types.ts'
import { placesIn, withoutStyles } from './text.ts'

/** How a comment for ESLint opens: <!-- eslint-disable, and what closes each. */
const COMMENT = /(<!--|\/\*|\/\/)\s*eslint-([\w-]+)/g
const CLOSES: Record<string, string> = { '<!--': '-->', '/*': '*/', '//': '\n' }

interface Directive {
  turns: 'off' | 'on'
  /** None: every rule. */
  rules: readonly string[]
  at: number
  /** The one line it's about. None: everything after it. */
  line?: number
}

/** The findings that no comment silences. */
export function withoutSilenced(source: string, findings: readonly Finding[]): Finding[] {
  const directives = directivesIn(source)
  const placeOf = placesIn(source)
  return findings.filter(({ rule, start }) => {
    const about = directives.filter((each) => each.rules.length === 0 || each.rules.includes(`melzin/${rule}`))
    const isOff = about.findLast((each) => each.line === undefined && each.at <= start)?.turns === 'off'
    return !isOff && !about.some((each) => each.line === placeOf(start).line)
  })
}

function directivesIn(source: string): Directive[] {
  const placeOf = placesIn(source)
  // ESLint reads none of a style's
  const comments = [...withoutStyles(source).matchAll(COMMENT)]
  return comments.flatMap((comment): Directive[] => {
    const [opening, mark, word] = comment
    const end = source.indexOf(CLOSES[mark!]!, comment.index)
    const at = end < 0 ? source.length : end
    const rules = source.slice(comment.index + opening.length, at).split(/\s-{2,}\s/)[0]!.split(/[\s,]+/).filter(Boolean)
    if (word === 'disable-line') return [{ turns: 'off', rules, at, line: placeOf(comment.index).line }]
    if (word === 'disable-next-line') return [{ turns: 'off', rules, at, line: placeOf(at).line + 1 }]
    // For more than a line, ESLint doesn't read //
    if (mark === '//' || (word !== 'disable' && word !== 'enable')) return []
    return [{ turns: word === 'disable' ? 'off' : 'on', rules, at }]
  })
}
