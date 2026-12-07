// Every rule on a Svelte view: those about how Svelte writes a component, each in its module, and those
// about plain JavaScript (../script), on the view's scripts and the expressions in its markup.

import type { Finding } from '../../types.ts'
import type { ReadView } from '../../svelte.ts'
import { appImports, valueImports } from '../script/imports.ts'
import { clock, globalFindings } from '../script/globals.ts'
import { networkFindings } from '../script/network.ts'
import { walkTree } from '../script/tree.ts'
import { codeOf, namesIn } from './code.ts'
import { appLinks, unkeyedLists } from './markup.ts'
import { callbacksNotObjects, takesProps, untypedProps } from './props.ts'
import { outerStyles } from './styles.ts'
import { svelte4 } from './svelte4.ts'

export { codeOf }

/** What breaks the rules in a view, in the file's order. `file`: its path, for its name in a fix. */
export function viewFindings(view: ReadView, file: string): Finding[] {
  const roots = codeOf(view)
  const declared = namesIn(roots)
  return [
    ...appImports(valueImports(roots)),
    ...networkFindings(roots, declared),
    ...[...globalFindings(roots, declared), ...svelteDates(view, roots)].map((found) => inSvelte(view, found)),
    ...untypedProps(view),
    ...callbacksNotObjects(view),
    ...(takesProps(view) ? appLinks(view) : []),
    ...unkeyedLists(view),
    ...svelte4(view, declared, file),
    ...outerStyles(view),
  ].sort((a, b) => a.start - b.start)
}

/** With what a Svelte view can do about it. */
function inSvelte({ read }: ReadView, found: Finding): Finding {
  const isIn = (place: { start: number; end: number } | undefined) => place !== undefined && place.start <= found.start && found.end <= place.end
  const isDefault = isIn(read.call?.declarator.id) || read.props.some((each) => isIn(each.at))
  const id = found.rule === 'no-random' ? " For an element's id, use $props.id()." : ''
  return { ...found, message: `${found.message}${id}${isDefault ? " It's in a prop's default: leave that out, and make the prop required." : ''}` }
}

/** `new SvelteDate()`, from svelte/reactivity: a Date, so it reads the clock too. */
function svelteDates({ reading }: ReadView, roots: readonly unknown[]): Finding[] {
  const found: Finding[] = []
  if (reading.imported.get('SvelteDate') !== 'svelte/reactivity') return found
  for (const root of roots) {
    walkTree(root, (node) => {
      if (node.type !== 'NewExpression' || node.callee.name !== 'SvelteDate' || node.arguments.length > 0) return
      found.push({ rule: 'no-clock', start: node.start, end: node.end, message: clock('new SvelteDate()', 'now: Date') })
    })
  }
  return found
}
