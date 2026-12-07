// Where an offset is in a file's text, a component's text without its styles, and code and names in a message.

/** A place in a file as editors count it: the line and the column, both from 1. */
export interface Place {
  line: number
  column: number
}

/** Where an offset in a text is. */
export function placesIn(source: string): (offset: number) => Place {
  const starts = [0]
  for (let at = source.indexOf('\n'); at >= 0; at = source.indexOf('\n', at + 1)) starts.push(at + 1)
  return (offset) => {
    const line = starts.findLastIndex((start) => start <= offset)
    return { line: line + 1, column: offset - starts[line]! + 1 }
  }
}

/** A component's text with its styles blanked, so the rest is where it was. */
export function withoutStyles(source: string): string {
  return source.replace(/<style[\s>][^]*?<\/style>/g, (style) => style.replace(/[^\n]/g, ' '))
}

/** Code as a message repeats it: … when it's long. */
export function short(code: string): string {
  return code.length > 60 ? '…' : code
}

/** 'vote', 'load and vote', 'load, vote and 3 more'. `most`: how many it names at most. */
export function listed(names: readonly string[], most = 3): string {
  const last = names.length > most ? `${names.length - most + 1} more` : names.at(-1)!
  return names.length === 1 ? last : `${names.slice(0, names.length > most ? most - 1 : -1).join(', ')} and ${last}`
}
