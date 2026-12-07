// no-outer-styles: the view's own elements styled by what's around the view. A rule about the document
// (a theme, the reading direction) is fine, since the preview file and the themes set it on the canvas.
// So is one that styles what the view renders from elsewhere, like {@html} or a child component, and one
// for an element inside of that: `:global([data-state='open']) .icon`, in a component that's open.

import type { Finding } from '../../types.ts'
import type { ReadView } from '../../svelte.ts'
import { walkTree, type Node } from '../script/tree.ts'
import { codeOf } from './code.ts'

/** What a selector says of the whole document, whichever element has it. */
const DOCUMENT: readonly RegExp[] = [
  // html, body.open, :root
  /(?<![\w.#-])(html|body)\b|:root\b/,
  // [dir='rtl'], :lang(ar), .rtl
  /[[:](dir|lang)\b|\.(rtl|ltr)\b/,
  // .dark, .darkMode, [data-theme='sepia'], .high-contrast
  /theme|scheme|contrast|dark|mode\b|\blight\b/i,
]

/** The selectors for the view's own elements that only match inside one that isn't: `:global(.card:hover) .menu`. */
export function outerStyles(view: ReadView): Finding[] {
  const { ast, reading } = view
  if (!ast.css) return []
  const text = ({ start, end }: Node) => reading.source.slice(start, end).trim().replace(/\s+/g, ' ')
  const written = possibleNames(codeOf(view))
  const elements = knownElements(view).map((element) => possibleNames([{ ...element, fragment: null }]))
  const isOutside = (part: Node) => {
    const names = askedBy(part)
    return names.length > 0 && !names.some((name) => written.has(name)) && !DOCUMENT.some((each) => each.test(text(part)))
  }
  const isKnown = (part: Node) => elements.some((names) => askedBy(part).every((name) => names.has(name)))

  return selectorsIn(ast.css.children).flatMap((selector): Finding[] => {
    const parts: Node[] = selector.children
    const own = parts.find((part) => !isGlobal(part))
    if (own === undefined || !isKnown(own)) return []
    const outer = parts.slice(0, parts.indexOf(own)).find(isOutside)
    if (outer === undefined) return []
    const needed = (outer.selectors as Node[]).map((each) => text(each.args ?? each)).join('')
    const message = `${text(selector)} needs ${needed} around the view, so the view looks different where that isn't, as on the canvas. Take a prop for it, and style a class of the view's own.`
    return [{ rule: 'no-outer-styles', start: selector.start, end: selector.end, message }]
  })
}

/** Every selector in the styles, also in @media and in other rules. */
function selectorsIn(rules: readonly Node[]): Node[] {
  return rules.flatMap(({ prelude, block }): Node[] => [...(prelude?.children ?? []), ...selectorsIn(block?.children ?? [])])
}

/** A part that matches anywhere in the page: `:global(.card)`, with `:hover` or not. */
function isGlobal({ selectors: [first, ...others] }: Node): boolean {
  return isGlobalPseudo(first) && others.every((each: Node) => each.type.startsWith('Pseudo'))
}

function isGlobalPseudo({ type, name }: Node): boolean {
  return type === 'PseudoClassSelector' && name === 'global'
}

/** The tag, the classes, the id and the attributes that a part of a selector asks of an element: card and open, for `:global(.card[open]):hover`. */
function askedBy(part: Node): string[] {
  return (part.selectors as Node[]).flatMap((each): string[] => {
    // A bare :global { … } asks nothing
    if (isGlobalPseudo(each)) return (each.args?.children ?? []).flatMap((selector: Node) => selector.children.flatMap(askedBy))
    return /^(Type|Class|Id|Attribute)Selector$/.test(each.type) && each.name !== '*' ? [each.name] : []
  })
}

/** Every name in the code that an element of the view's own can have: a tag's, an attribute's, and any word in a string or key of an object, since those can be classes. */
function possibleNames(code: readonly unknown[]): Set<string> {
  const names = new Set<string>()
  walkTree(code, (node, parent) => {
    // What's only compared is no class: channel.type === 'group'
    if (node.type === 'BinaryExpression' && node.operator !== '+') return false
    if (/^(RegularElement|Attribute|ClassDirective)$/.test(node.type)) names.add(node.name)
    if (node.type === 'Property' && parent?.type === 'ObjectExpression' && node.key.type === 'Identifier') names.add(node.key.name)
    for (const word of stringOf(node, parent).split(/[^\w-]+/)) names.add(word)
  })
  return names
}

/** What a string or an attribute says there. The page's own text is neither. */
function stringOf({ type, data, value }: Node, parent: Node | undefined): string {
  if (type === 'Text') return parent?.type === 'Attribute' ? data : ''
  if (type === 'TemplateElement') return value.raw
  return type === 'Literal' && typeof value === 'string' ? value : ''
}

/** The elements that only have the view's own around them, with the classes and attributes it writes. A component, and a snippet, can be in anything. */
function knownElements({ ast, takes }: ReadView): Node[] {
  const classes = new Set(takes.props.filter((prop) => /class/i.test(prop.name)).map((prop) => prop.local ?? prop.name))
  const found: Node[] = []
  walkTree(ast.fragment, (node) => {
    if (/^(Component|SvelteComponent|SvelteSelf|SnippetBlock)$/.test(node.type)) return false
    if (!/^(Regular|Svelte)Element$/.test(node.type)) return
    found.push(node)
    return !takesAttributes(node, classes)
  })
  return found
}

/** Whether an element can have more than the view writes on it: a custom element, or one with `{...rest}`, `use:sortable` or a prop like `className`. */
function takesAttributes({ name, attributes }: Node, classes: ReadonlySet<string>): boolean {
  let found = name.includes('-')
  walkTree(attributes, (node) => {
    found ||= /^(SpreadAttribute|UseDirective|AttachTag)$/.test(node.type) || (node.type === 'Identifier' && classes.has(node.name))
  })
  return found
}
