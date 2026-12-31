// What a file loads when it runs, for what a change touches (changes/): every module it imports, whatever
// its code does with them, the files it points to with new URL(…, import.meta.url), the files it may load
// by a pattern, and its styles' text. Unlike the rules, which count only what a file uses, it errs toward
// loading more: TypeScript drops an import whose names are types alone unless verbatimModuleSyntax keeps
// it, so such an import counts, and a change counted for too many stories only checks more of them.
// Pure: the trees come from the analyzer's parsers.

import { isType } from './rules/script/imports.ts'
import { walkTree, type Node } from './rules/script/tree.ts'

export interface SourceLoads {
  /** The modules it imports or requires, as written: './Card.svelte', '$lib/format', './logo.png?url'. */
  specifiers: string[]
  /** The files it points to by their address from its own, as new URL('./logo.png', import.meta.url) does. */
  urls: string[]
  /**
   * The files it may load by a pattern, as written: import.meta.glob's, and './icons/*.svg' for an import()
   * or a new URL(…, import.meta.url) with a template or a sum in it, as Vite turns them into patterns.
   */
  globs: string[]
  /** Its styles, which name files too: a component's <style> blocks. */
  styles: Style[]
}

/** A stylesheet written in a file, and its language: 'css', 'scss', 'less'… */
export interface Style {
  text: string
  lang: string
}

/** What the trees load: a module's program, or a view's scripts and markup, with the view's text for its styles. */
export function loadsOf(roots: unknown, source?: string): SourceLoads {
  const specifiers = new Set<string>()
  const urls = new Set<string>()
  const globs = new Set<string>()
  const add = (node: Node | undefined, to: Set<string>) => {
    const written = patternOf(node)
    if (written === undefined) return
    if (written.includes('*')) globs.add(written)
    else to.add(written)
  }
  walkTree(roots, (node) => {
    switch (node.type) {
      case 'ImportDeclaration':
        // `import type` is gone when the code runs; `import { type A }` can stay, as `import {}`
        if (!isType(node)) add(node.source, specifiers)
        break
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration':
        if (node.source && !isType(node)) add(node.source, specifiers)
        break
      case 'ImportExpression':
        add(node.source, specifiers)
        break
      case 'CallExpression':
        if (isImportMeta(node.callee, 'glob')) for (const each of globPatterns(node.arguments)) globs.add(each)
        // require('./plugin.cjs'), in a config that's CommonJS
        else if (node.callee?.type === 'Identifier' && node.callee.name === 'require' && node.arguments?.length === 1) add(node.arguments[0], specifiers)
        break
      case 'NewExpression':
        if (isAddress(node)) add(node.arguments[0], urls)
        break
    }
  })
  return { specifiers: [...specifiers], urls: [...urls], globs: [...globs], styles: source === undefined ? [] : stylesIn(source) }
}

/** An address that a script's code has, and where it's written there. */
export interface WrittenAddress {
  address: string
  start: number
  end: number
}

/** The files that a module points to by their address from its own, where they're written out. */
export function addressesIn(tree: unknown): WrittenAddress[] {
  const found: WrittenAddress[] = []
  walkTree(tree, (node) => {
    if (!isAddress(node)) return
    const [written] = node.arguments as [Node]
    const address = textOf(written)
    if (address !== undefined) found.push({ address, start: written.start, end: written.end })
  })
  return found
}

/** Whether a node is a file's address from the module's own: new URL(…, import.meta.url). */
function isAddress(node: Node): boolean {
  return node.type === 'NewExpression' && node.callee?.type === 'Identifier' && node.callee.name === 'URL' && isImportMeta(node.arguments?.[1], 'url')
}

/** The <style> blocks in a text, wherever they are: a component's own, or one in its <svelte:head>. */
export function stylesIn(source: string): Style[] {
  return [...source.matchAll(/<style(\s[^>]*)?>([^]*?)<\/style\s*>/gi)].map(([, attributes = '', text = '']) => {
    const lang = /\b(?:lang|type)\s*=\s*["']?(?:text\/)?([\w-]+)/i.exec(attributes)?.[1]?.toLowerCase()
    return { text, lang: lang ?? 'css' }
  })
}

/**
 * A specifier as written, or a pattern with `*` for what's worked out when the code runs: a template's
 * `${…}`, or what's added to a string. Undefined when it starts with what's worked out, like import(name),
 * which can be any file.
 */
function patternOf(node: Node | undefined): string | undefined {
  if (node === undefined || node === null) return undefined
  const parts = partsOf(node)
  if (parts === undefined) return undefined
  const pattern = parts.join('').replace(/\*+/g, '*')
  return pattern === '' || pattern.startsWith('*') ? undefined : pattern
}

/** The written parts of a string, with `*` for each part worked out when the code runs. */
function partsOf(node: Node): string[] | undefined {
  if (node.type === 'Literal') return typeof node.value === 'string' ? [node.value] : undefined
  if (node.type === 'TemplateLiteral') {
    return node.quasis.flatMap((quasi: Node, index: number) => [String(quasi.value?.cooked ?? quasi.value?.raw ?? ''), ...(index < node.expressions.length ? ['*'] : [])])
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') return [...(partsOf(node.left) ?? ['*']), ...(partsOf(node.right) ?? ['*'])]
  return undefined
}

/** Whether a node is import.meta.<name>. */
function isImportMeta(node: Node | undefined, name: string): boolean {
  if (node?.type !== 'MemberExpression' || node.computed) return false
  const { object, property } = node
  return object?.type === 'MetaProperty' && object.meta?.name === 'import' && object.property?.name === 'meta' && property?.name === name
}

/** The patterns an import.meta.glob() call names, after its `base`. One that leaves files out ('!…') leaves out none here. */
function globPatterns(args: readonly Node[]): string[] {
  const [first, options] = args
  const written = first?.type === 'ArrayExpression' ? (first.elements as Node[]).map(textOf) : [textOf(first)]
  const patterns = written.filter((each): each is string => each !== undefined && each !== '' && !each.startsWith('!'))
  const base = baseOf(options)
  return base === undefined ? patterns : patterns.map((each) => (each.startsWith('/') ? each : joinBase(base, each)))
}

/** A string as written, when it has no `${…}`. */
function textOf(node: Node | undefined): string | undefined {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return String(node.quasis[0]?.value?.cooked ?? '')
  return undefined
}

/** import.meta.glob's `base` option, when it's written out. */
function baseOf(options: Node | undefined): string | undefined {
  if (options?.type !== 'ObjectExpression') return undefined
  for (const property of options.properties ?? []) {
    if ((property.key?.name ?? property.key?.value) === 'base') return textOf(property.value)
  }
  return undefined
}

/** './lib' and './icons/*.svg' make './lib/icons/*.svg': placed, as the file's other names are, the path is made plain. */
function joinBase(base: string, pattern: string): string {
  return `${base.replace(/\/+$/, '')}/${pattern.replace(/^\.\//, '')}`
}
