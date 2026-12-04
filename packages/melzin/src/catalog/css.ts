// What a stylesheet defines, read from its text: its custom properties (with where each is declared),
// its classes, @keyframes and @font-face families, and what it @imports. htmlboard's reader, which
// reads enough of CSS for that: rules, nesting, strings and comments. Tailwind 4's `@theme` declares
// variables too, and its `@utility` makes a class. Pure.

import type { Stylesheet } from './types.ts'

/** At-rules that hold rules for the page; the others (@keyframes, @font-face, @page…) don't. */
const GROUPING_RULES = new Set(['media', 'supports', 'layer', 'container', 'scope', 'starting-style', 'document'])

const IMPORT = /^@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)|"([^"]*)"|'([^']*)')/i

/** A rule: its prelude (a selector or an at-rule), the text of its own declarations, and the rules inside it. */
interface Rule {
  prelude: string
  text: string
  rules: Rule[]
}

/** What a stylesheet's text defines. */
export function readStylesheet(css: string): Omit<Stylesheet, 'file'> {
  const tree = parseCss(css)
  const variables = new Map<string, Map<string, string>>() // where → name → value
  const classes = new Set<string>()
  const keyframes = new Set<string>()
  const fonts = new Set<string>()
  const declare = (where: string, text: string) => {
    for (const declaration of splitTopLevel(text, ';')) {
      const match = /^\s*(--[^:\s]+)\s*:([\s\S]*)$/.exec(declaration)
      if (match === null) continue
      let names = variables.get(where)
      if (names === undefined) variables.set(where, (names = new Map()))
      names.set(match[1]!, match[2]!.replace(/\s+/g, ' ').trim())
    }
  }
  const walk = (rules: Rule[], at: string, selector: string) => {
    for (const { prelude, text, rules: inner } of rules) {
      if (prelude.startsWith('@')) {
        const name = /^@(?:-[a-z]+-)?([\w-]+)/i.exec(prelude)?.[1]?.toLowerCase()
        if (name === 'keyframes') keyframes.add(unquote(prelude.replace(/^@[\w-]+/, '')))
        else if (name === 'font-face') {
          const family = splitTopLevel(text, ';')
            .map((declaration) => /^\s*font-family\s*:([\s\S]*)$/i.exec(declaration)?.[1])
            .find((value) => value !== undefined)
          if (family !== undefined) fonts.add(unquote(family))
        } else if (name === 'theme') {
          // Tailwind 4: `@theme { --color-brand: … }`, `@theme inline { … }`
          declare(prelude, text)
          walk(inner, prelude, selector)
        } else if (name === 'utility') {
          const utility = prelude.replace(/^@utility\s+/i, '').trim()
          if (utility !== '') classes.add(utility)
        } else if (name !== undefined && GROUPING_RULES.has(name)) {
          const where = at ? `${at} ${prelude}` : prelude
          if (selector) declare(`${where} ${selector}`, text)
          walk(inner, where, selector)
        }
      } else if (prelude) {
        const resolved = selector ? nest(selector, prelude) : prelude
        for (const name of classesOf(prelude)) classes.add(name)
        declare(at ? `${at} ${resolved}` : resolved, text)
        walk(inner, at, resolved)
      }
    }
  }
  walk(tree.rules, '', '')
  return {
    variables: [...variables].flatMap(([where, names]) => [...names].map(([name, value]) => ({ where, name, value }))),
    classes: [...classes],
    keyframes: [...keyframes],
    fonts: [...fonts],
    imports: importsOf(tree),
  }
}

/**
 * A stylesheet as a tree of rules, enough to read what it defines: each rule's prelude, the text of
 * its own declarations, and the rules inside it. Comments are dropped.
 */
function parseCss(css: string): Rule {
  const root: Rule = { prelude: '', text: '', rules: [] }
  const open = [root]
  let text = ''
  let quote: string | null = null
  for (let i = 0; i < css.length; i++) {
    const char = css[i]!
    if (quote !== null) {
      text += char
      if (char === '\\') text += css[++i] ?? ''
      else if (char === quote || char === '\n') quote = null
    } else if (char === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      i = end < 0 ? css.length : end + 1
    } else if (char === '"' || char === "'") {
      quote = char
      text += char
    } else if (char === '{') {
      // The declarations before a nested rule end with ";", then comes its prelude
      const parts = splitTopLevel(text, ';')
      const rule: Rule = { prelude: parts.pop()!.trim(), text: '', rules: [] }
      open.at(-1)!.text += parts.map((part) => `${part};`).join('')
      open.at(-1)!.rules.push(rule)
      open.push(rule)
      text = ''
    } else if (char === '}') {
      open.at(-1)!.text += text
      text = ''
      if (open.length > 1) open.pop()
    } else {
      text += char
    }
  }
  open.at(-1)!.text += text
  return root
}

/** `text` split at `separator`, except inside strings, parentheses and brackets. */
function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quote: string | null = null
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quote !== null) {
      if (char === '\\') i++
      else if (char === quote || char === '\n') quote = null
    } else if (char === '"' || char === "'") quote = char
    else if (char === '(' || char === '[') depth++
    else if ((char === ')' || char === ']') && depth > 0) depth--
    else if (char === separator && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

/** What a stylesheet @imports, as written. */
function importsOf(tree: Rule): string[] {
  return splitTopLevel(tree.text, ';').flatMap((statement) => {
    const match = IMPORT.exec(statement.trim())
    const url = match?.slice(1).find((value) => value !== undefined)
    return url === undefined ? [] : [url]
  })
}

/** The class names in a selector, not counting its strings and attribute selectors. */
function classesOf(selector: string): string[] {
  const bare = selector.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '').replace(/\[[^\]]*\]/g, '')
  return [...bare.matchAll(/\.(-?(?:[_a-zA-Z\u0080-\uFFFF]|\\.)(?:[\w\u0080-\uFFFF-]|\\.)*)/g)].map((match) => match[1]!)
}

/** A nested rule's selector, written out: `&` is the rule around it. */
function nest(outer: string, inner: string): string {
  const scope = splitTopLevel(outer, ',').length > 1 ? `:is(${outer})` : outer
  return splitTopLevel(inner, ',')
    .map((part) => part.trim())
    .map((part) => (part.includes('&') ? part.replaceAll('&', scope) : `${scope} ${part}`))
    .join(', ')
}

function unquote(text: string): string {
  return text.trim().replace(/^(["'])(.*)\1$/, '$2')
}
