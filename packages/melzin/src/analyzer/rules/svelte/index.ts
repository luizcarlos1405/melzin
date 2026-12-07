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
    ...globalFindings(roots, declared).map(withElementId),
    ...svelteDates(view, roots),
    ...untypedProps(view),
    ...callbacksNotObjects(view),
    ...(takesProps(view) ? appLinks(view) : []),
    ...unkeyedLists(view),
    ...svelte4(view, declared, file),
    ...outerStyles(view),
  ].sort((a, b) => a.start - b.start)
}

function withElementId(found: Finding): Finding {
  return found.rule === 'no-random' ? { ...found, message: `${found.message} For an element's id, use $props.id().` } : found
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
