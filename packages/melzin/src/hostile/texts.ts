// Texts as a page shows them, and longer ones made out of their own words, for a view to be tried with
// what an app's data can be (states.ts). Pure.

/** A text on one line, as most pages show it. */
export function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** An email address: the name before the @, and the rest. */
const EMAIL = /^([^\s@]+)(@[^\s@]+\.[^\s@.]+)$/

/** Whether a text is an email address, which is one word however long. */
export function isEmail(text: string): boolean {
  return EMAIL.test(flat(text))
}

/** An email address in two: its name, and the rest from the @ on. Any other text is all name. */
export function emailParts(text: string): [name: string, rest: string] {
  const [, name, rest] = EMAIL.exec(flat(text)) ?? []
  return name === undefined || rest === undefined ? [text, ''] : [name, rest]
}

/** Where a link or a picture leads: https://example.com/a.png, /polls on this site, ./ana.png or data: itself. */
const ADDRESS = /^(?:(?:[a-z][\w+.-]*:\/\/|(?:data|blob):|\.{0,2}\/)\S*|\S+\.(?:avif|gif|jpe?g|png|svg|webp))$/i

/** Whether a text is an address, which leads somewhere rather than being read. */
export function isAddress(text: string): boolean {
  return ADDRESS.test(text)
}

/** A text of this many characters: its own words over and over, or an email whose name is as long as that takes. */
export function textOf(text: string, length: number): string {
  // Its line breaks stay, since a page can keep them: an address on three lines has more lines, not longer ones
  const lines = text.trim().replace(/\s+/g, (space) => (space.includes('\n') ? '\n' : ' '))
  const [name, rest] = emailParts(lines)
  const own = Array.from(name)
  if (own.length === 0) return text
  const between = rest !== '' ? [] : [lines.includes('\n') ? '\n' : ' ']
  const long = [...own]
  while (long.length < length) long.push(...between, ...own)
  const cut = long.slice(0, length - rest.length)
  // A space at its end would take no room
  if (/\s/.test(cut.at(-1) ?? '')) cut[cut.length - 1] = own[0]!
  return cut.join('') + rest
}

/** One word of this many letters, out of the text's own: 'Checkoutdesigncheckoutde'. */
export function wordOf(text: string, length: number): string {
  const own = Array.from(text).filter((each) => /\p{L}/u.test(each))
  if (own.length === 0) return text
  const long = [...own]
  while (long.length < length) long.push(...own.map((each) => each.toLowerCase()))
  return long.slice(0, length).join('')
}

/** The letters in a text's longest word: what a box has to hold on one line. */
export function longestWord(text: string): number {
  return Math.max(0, ...flat(text).split(' ').map((word) => Array.from(word).length))
}
