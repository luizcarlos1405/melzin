// A file's types and what they're made of, by name, for the shapes of what a view takes (shape.ts): the
// interfaces and aliases it declares, its constants, and what it imports and exports. From its top-level
// statements, whichever parser read them: Svelte's for a component, or Vite's for a module. Pure.

import { importedName, nameOf } from './rules/script/imports.ts'
import type { Node } from './rules/script/tree.ts'
import type { DeclaredType, NameElsewhere, TypeNames } from './shape.ts'

/** `typedefs`: the types its JSDoc declares, which a file exports without saying so. */
export function typeNames(body: readonly Node[], typedefs: ReadonlyMap<string, DeclaredType> = new Map()): TypeNames {
  const declared = new Map(typedefs)
  const constants = new Map<string, Node>()
  const imports = new Map<string, NameElsewhere>()
  const exports = new Map<string, { own: string } | NameElsewhere>([...typedefs.keys()].map((name) => [name, { own: name }]))
  const all: string[] = []

  /** Notes what a statement declares, and says its names. */
  const declare = (node: Node | null | undefined): string[] => {
    if (node?.type === 'VariableDeclaration') {
      if (node.kind !== 'const') return []
      return (node.declarations as Node[]).flatMap(({ id, init }) => {
        if (id.type !== 'Identifier' || !init) return []
        constants.set(id.name, init)
        return [id.name as string]
      })
    }
    const kind = node?.type === 'TSInterfaceDeclaration' ? 'interface' : node?.type === 'TSTypeAliasDeclaration' ? 'alias' : undefined
    if (node === null || node === undefined || kind === undefined) return []
    declared.set(node.id.name, { kind, node })
    return [node.id.name]
  }

  for (const statement of body) {
    const specifier: string | undefined = statement.source?.value
    switch (statement.type) {
      case 'ImportDeclaration':
        for (const each of statement.specifiers as Node[]) imports.set(each.local.name, { specifier: specifier!, name: importedName(each) })
        break
      case 'ExportAllDeclaration':
        if (statement.exported) exports.set(nameOf(statement.exported), { specifier: specifier!, name: '*' })
        else all.push(specifier!)
        break
      case 'ExportNamedDeclaration':
        for (const name of declare(statement.declaration)) exports.set(name, { own: name })
        for (const each of (statement.specifiers ?? []) as Node[]) {
          const name = nameOf(each.local)
          exports.set(nameOf(each.exported), specifier === undefined ? { own: name } : { specifier, name })
        }
        break
      case 'ExportDefaultDeclaration': {
        const [name] = declare(statement.declaration)
        const own: unknown = name ?? (statement.declaration.type === 'Identifier' ? statement.declaration.name : undefined)
        if (typeof own === 'string') exports.set('default', { own })
        break
      }
      default:
        declare(statement)
    }
  }
  return { declared, constants, imports, exports, all }
}
