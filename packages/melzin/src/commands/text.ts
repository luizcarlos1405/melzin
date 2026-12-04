// The commands' words: counts, lists, wrapped lines and cut text, for output that reads as sentences,
// in plain text under 100 columns. Pure.

/** The width text is wrapped at. */
export const COLUMNS = 100

/** '1 story', '3 stories': `many` defaults to `one` with an s. */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** 'mobile', 'mobile and desktop', 'mobile, tablet and desktop'; `and` can be 'or'. */
export function list(items: readonly string[], and = 'and'): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} ${and} ${items.at(-1)}`
}

/**
 * Each line of the text in lines of at most `width` columns, broken at spaces, the lines it makes
 * starting with `indent`. A line keeps its own start, so it can carry a prefix:
 * wrap('  check     renders every story…', 100, ' '.repeat(12)). A word longer than a line stays whole.
 */
export function wrap(text: string, width = COLUMNS, indent = ''): string {
  return text
    .split('\n')
    .map((line) => wrapLine(line, width, indent))
    .join('\n')
}

function wrapLine(text: string, width: number, indent: string): string {
  const lines: string[] = []
  let line = text
  while (line.length > width) {
    // Never at the line's leading spaces
    const start = line.length - line.trimStart().length
    let at = line.lastIndexOf(' ', width)
    if (at <= start) at = line.indexOf(' ', width)
    if (at <= start) break
    lines.push(line.slice(0, at).trimEnd())
    line = indent + line.slice(at + 1).trimStart()
  }
  if (lines.length === 0 || line.trim() !== '') lines.push(line)
  return lines.join('\n')
}

/** The text on one line, cut to at most `most` characters with an ellipsis: 'Results show af…'. */
export function cut(text: string, most: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > most ? `${flat.slice(0, Math.max(0, most - 1)).trimEnd()}…` : flat
}

/** A name for a file: lowercase letters, digits and dashes, at most `most` characters. 'Pizza 42%' is 'pizza-42'. */
export function slug(text: string, most = 80): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, most)
    .replace(/-+$/, '')
}
