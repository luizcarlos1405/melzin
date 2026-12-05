// An element of a design's page, named so an agent can find it: a short CSS selector that matches it
// and nothing else, and a bit of its text. The rows of `melzin inspect` and the element picked on the
// canvas (`melzin state`) are named this way, so what they say goes straight into `melzin shot -s`.
// Ported from htmlboard's client/elements.js, with one change: class names a build makes up are left
// out, since a selector with one stops matching after the next build.

/** A class that needs no escaping (md:flex and w-1/2 do, and say little anyway). */
const PLAIN = /^-?[_a-zA-Z][\w-]*$/

/**
 * The class names a build makes up, as the server side names them (Served.generatedClasses, a
 * RegExp's source); undefined for none, or for a source that isn't a RegExp.
 */
export function generatedPattern(source: string | undefined): RegExp | undefined {
  if (source === undefined || source === '') return undefined
  try {
    return new RegExp(source)
  } catch {
    return undefined
  }
}

/**
 * A class name a build makes up, which changes from build to build: one of `generated`, like Svelte's
 * scoping class, which may have no digit (svelte-qweyia); or after a dash or an underscore, a run of 5
 * or more letters and digits that mixes both, like emotion's css-1abc2de or CSS modules' _abc12.
 * Tailwind's text-2xl and col-6 aren't.
 */
export function looksGenerated(name: string, generated?: RegExp): boolean {
  if (generated?.test(name) === true) return true
  return name
    .split(/[-_]/)
    .slice(1)
    .some((part) => part.length >= 5 && /\d/.test(part) && /[a-z]/i.test(part))
}

/**
 * The shortest selector that finds `el` and nothing else in its page: its own name (an id, or its tag
 * and first classes, which div and span go without), with the child it is when that's needed, after
 * one element around it when that's needed; else its path from the nearest id, or the body.
 * `generated`: the class names its build makes up (generatedPattern), left out with the ones that
 * look made up.
 */
export function selectorOf(el: Element, generated?: RegExp): string {
  const doc = el.ownerDocument
  if (el === doc.documentElement) return 'html'
  if (el === doc.body) return 'body'
  const only = (selector: string) => {
    try {
      const found = doc.querySelectorAll(selector)
      return found.length === 1 && found[0] === el
    } catch {
      return false
    }
  }
  // How a node can be named: by an id no other element has; else by its tag and classes, alone or
  // with the child it is
  const names = (node: Element): string[] => {
    if (node.id && doc.querySelectorAll(`#${CSS.escape(node.id)}`).length === 1) return [`#${CSS.escape(node.id)}`]
    const classes = [...node.classList]
      .filter((name) => PLAIN.test(name) && !looksGenerated(name, generated))
      .slice(0, 2)
      .map((name) => `.${name}`)
      .join('')
    const base = classes && (node.localName === 'div' || node.localName === 'span') ? classes : `${node.localName}${classes}`
    const index = node.parentElement ? [...node.parentElement.children].indexOf(node) + 1 : 1
    return [base, `${base}:nth-child(${index})`]
  }
  const own = names(el)
  for (const name of own) if (only(name)) return name
  for (let around = el.parentElement; around && around !== doc.documentElement; around = around.parentElement) {
    for (const outer of names(around)) {
      for (const name of own) if (only(`${outer} ${name}`)) return `${outer} ${name}`
    }
  }
  // Its whole path, each step the child it is, from the nearest id or the body: its shortest end
  // that still finds only it, else all of it
  const path: string[] = []
  for (let node: Element | null = el; node && node !== doc.body && node !== doc.documentElement; node = node.parentElement) {
    const [base = '', nth = base] = names(node)
    path.unshift(nth)
    if (base.startsWith('#')) break
  }
  for (let start = path.length - 2; start > 0; start--) {
    const end = path.slice(start).join(' ')
    if (only(end)) return end
  }
  return path[0]!.startsWith('#') ? path.join(' > ') : `body > ${path.join(' > ')}`
}

/** A bit of what an element says: its text, else its label, alt text or placeholder, at most `most` characters. */
export function textOf(el: Element, most = 40): string {
  const said =
    ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim() ||
    ['aria-label', 'alt', 'placeholder', 'title'].map((name) => el.getAttribute?.(name)).find(Boolean) ||
    (typeof (el as HTMLInputElement).value === 'string' ? (el as HTMLInputElement).value : '')
  const chars = Array.from(said) // by code point, so an emoji isn't cut in half
  return chars.length > most ? `${chars.slice(0, most - 1).join('')}…` : said
}
