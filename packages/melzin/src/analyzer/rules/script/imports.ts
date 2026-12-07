// no-app-imports: what a script imports that isn't on the canvas, like Meteor's and SvelteKit's own
// modules, Node's and the server's code. And what a script imports at all, for the server to follow.

import type { Finding } from '../../types.ts'
import { isValue, walkTree, type Node } from './tree.ts'

/** A module a script loads: an import, an `export … from`, or an import() of a name in quotes. Not a type's alone. */
export interface ValueImport {
  specifier: string
  /** The names it takes from there: 'vote', 'default', or '*' for the module as a whole. */
  names: string[]
  /** A module only exports them again, as with `export … from`, so they're for who takes them there. */
  isPassedOn?: true
  /** The specifier's place, quotes included. */
  start: number
  end: number
}

/** The modules the trees load, in order. */
export function valueImports(roots: readonly unknown[]): ValueImport[] {
  const found: ValueImport[] = []
  for (const root of roots) {
    walkTree(root, (node) => {
      const names = namesLoaded(node)
      if (names !== undefined) found.push({ specifier: node.source.value, names, start: node.source.start, end: node.source.end })
    })
  }
  return found
}

/**
 * The modules that a module loads, in order. TypeScript drops an import whose names are never used as values,
 * marked `type` or not, so it isn't here. This misses one that's kept: in JavaScript, or with verbatimModuleSyntax.
 */
export function moduleImports(program: Node): ValueImport[] {
  const used = new Set<string>()
  const exported = new Set<string>()
  walkTree(program, (node, parent, key) => {
    if (node.type !== 'Identifier') return
    if (parent?.type === 'ExportSpecifier' || parent?.type === 'ExportDefaultDeclaration') exported.add(node.name)
    else if (isValue(parent, key)) used.add(node.name)
  })
  return program.body.flatMap((statement: Node): ValueImport[] => {
    const loaded = valueImports([statement])
    const passedOn = loaded.map((each) => ({ ...each, isPassedOn: true as const }))
    if (statement.type.startsWith('Export') && statement.source) return passedOn
    if (statement.type !== 'ImportDeclaration' || statement.specifiers.length === 0) return loaded
    const names: string[] = statement.specifiers.map((each: Node) => each.local.name)
    if (names.some((name) => used.has(name))) return loaded
    return names.some((name) => exported.has(name)) ? passedOn : []
  })
}

/** The names a node takes from the module it loads. Undefined when it loads none, like `import type`. */
function namesLoaded(node: Node): string[] | undefined {
  switch (node.type) {
    case 'ImportExpression':
      return typeof node.source.value === 'string' ? ['*'] : undefined
    case 'ExportAllDeclaration':
      return isType(node) ? undefined : ['*']
    case 'ImportDeclaration':
    case 'ExportNamedDeclaration': {
      if (!node.source || isType(node)) return undefined
      if (node.specifiers.length === 0) return ['*'] // import './setup.ts'
      const names = valuesIn(node.specifiers).map(importedName)
      return names.length === 0 ? undefined : names // import { type Poll } loads nothing
    }
    default:
      return undefined
  }
}

/** Whether an import or an export is a type's alone, so there's nothing of it when the code runs. */
export function isType(node: Node): boolean {
  return (node.importKind ?? node.exportKind) === 'type'
}

/** The names in an import's or an export's braces that aren't a type's. */
export function valuesIn(specifiers: readonly Node[]): Node[] {
  return specifiers.filter((each) => !isType(each))
}

/** The name an import or an `export … from` takes from its module. */
export function importedName(specifier: Node): string {
  if (specifier.type === 'ImportDefaultSpecifier') return 'default'
  if (specifier.type === 'ImportNamespaceSpecifier') return '*'
  return nameOf(specifier.imported ?? specifier.local)
}

/** A name in an import or an export: `vote`, or `'vote'`. */
export function nameOf(node: Node): string {
  return node.name ?? node.value
}

/** A module that isn't on the canvas. */
interface AppModule {
  /** What it is, after its name: '$app/state only exists inside a SvelteKit app'. */
  is: string
  /** Why a view can't have it. */
  but: string
  /** What a view does instead. */
  fix: string
}

const OUTSIDE = 'and a view also runs outside it, on the canvas'
const IN_BROWSER = 'and a view runs in the browser'
const IN_HOST = 'Do this in the host: take its data as props, and send changes out through a callback.'

const METEOR: AppModule = { is: 'only exists inside a Meteor app', but: OUTSIDE, fix: IN_HOST }
const NODE: AppModule = { is: "is Node's", but: IN_BROWSER, fix: 'Do this on the server, and take the result as a prop.' }
const REMOTE: AppModule = { is: 'calls the server', but: "and there's none on the canvas", fix: IN_HOST }
const SERVER: AppModule = { is: 'is server code', but: IN_BROWSER, fix: 'Load the data in the host, and take it as props. For a type alone, write import type.' }

/** What a specifier names, when that isn't on the canvas. */
function appModule(specifier: string): AppModule | undefined {
  if (specifier.startsWith('meteor/')) return METEOR
  if (/^\$(app|env)\//.test(specifier)) return { is: 'only exists inside a SvelteKit app', but: OUTSIDE, fix: kitFix(specifier) }
  // By their bare names, only those that no package for the browser goes by, as one does by path or events
  if (/^(node:|(fs|os|net|tls|http|https|child_process|worker_threads)($|\/))/.test(specifier)) return NODE
  // The project's own files start with one of these. A package can be called anything
  return /^([./$#~]|@\/)/.test(specifier) ? serverFile(specifier) : undefined
}

/** A file that runs on the server, by the names SvelteKit and Meteor give one: $lib/server/db, ./db.server.ts, ./polls.remote. */
function serverFile(specifier: string): AppModule | undefined {
  const folders = specifier.replace(/^[$#~]/, '').split('/')
  const file = folders.pop()!.replace(/\.[cm]?[jt]s$/, '')
  if (file.endsWith('.remote')) return REMOTE
  if (file === 'server' || file.endsWith('.server')) return SERVER
  // With another extension it isn't code for the server: ./server/Card.svelte shows one
  return folders.includes('server') && !file.includes('.') ? SERVER : undefined
}

/** What a view does instead of importing one of SvelteKit's modules. */
function kitFix(specifier: string): string {
  if (/^\$(app\/)?env\//.test(specifier)) return 'Take the value as a prop.'
  switch (specifier) {
    case '$app/navigation':
      return "Take links as props and write <a href={href}>, or call a callback and let the host navigate. To do something after a navigation, take the page's path as a prop, and read it in an $effect."
    case '$app/state':
    case '$app/stores':
      return 'Take what the view shows of the page as props, like path: string.'
    case '$app/paths':
      return 'Take the whole link as a prop, like href: string, and let the host resolve it.'
    case '$app/forms':
      return "Send the form's values out through a callback, like onsubmit({ name }), and let the host submit them."
    case '$app/environment':
    case '$app/env': // its name from SvelteKit 3 on
      return 'Code in $effect and in event handlers only runs in the browser, so it needs no `browser`. Take anything else as a prop.'
    default:
      return IN_HOST
  }
}

/** Whether a specifier names what isn't on the canvas. */
export function isAppModule(specifier: string): boolean {
  return appModule(specifier) !== undefined
}

/** What's wrong with the imports of a view, or of a component it shows. */
export function appImports(imports: readonly ValueImport[]): Finding[] {
  return findingsFor(imports, ({ but, fix }) => `${but}. ${fix}`)
}

/** What's wrong with the imports that keep a file from loading: a module that views use, or any file that they only load along with others. */
export function missingImports(missing: readonly ValueImport[], isUsed: boolean): Finding[] {
  return findingsFor(missing, (_app, each) => `so this file can't load on the canvas. ${isUsed ? moduleFix(each) : LEAVE_OUT}`)
}

const LEAVE_OUT = "No view uses this file, so leave it out of the index.ts that brings it, and import it from its own path where it's used. For a type alone, write import type."

function moduleFix({ specifier, names }: ValueImport): string {
  const isForBrowser = /^\$app\/env(ironment)?$/.test(specifier) && names.every((name) => name === 'browser')
  if (isForBrowser) return "Write typeof window !== 'undefined' instead of `browser`."
  return "Move what needs it to a file the views don't import, or give the views what they take from this one as props."
}

/** A finding for each import of what isn't on the canvas. `rest`: what its message says after what that is. */
function findingsFor(imports: readonly ValueImport[], rest: (app: AppModule, each: ValueImport) => string): Finding[] {
  return imports.flatMap((each): Finding[] => {
    const app = appModule(each.specifier)
    if (app === undefined) return []
    return [{ rule: 'no-app-imports', start: each.start, end: each.end, message: `${each.specifier} ${app.is}, ${rest(app, each)}` }]
  })
}

/**
 * Whether an import that leads nowhere keeps its file from loading, as the app's do. For one of Node's,
 * Vite gives the browser an empty module, so only taking a name from it fails.
 */
export function isMissed({ specifier, names }: ValueImport): boolean {
  const app = appModule(specifier)
  return app === NODE ? names.some((name) => name !== 'default' && name !== '*') : app !== undefined
}
