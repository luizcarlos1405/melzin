// What an image of a page changes in the page's copy, decided without the page. The browser draws a
// design as an image from a copy of its page in an SVG <foreignObject> (client/picture.ts): a document
// of its own, in XML, which reads nothing it can't parse. One attribute XML can't hold, and the image
// draws nothing at all. Pure: the page is read in the browser, and this says what to write.

/**
 * A name XML can hold with no namespace given (XML 1.0's Name, but for its prefix): a letter of any
 * script or an underscore, then letters, digits, `-`, `.` and a few marks. The prefix can only be
 * `xml:`, the one XML always knows: any other, as in Alpine's `x-on:click`, it would look up and not
 * find.
 */
const XML_NAME =
  /^(?:xml:)?[A-Z_a-z\u{C0}-\u{D6}\u{D8}-\u{F6}\u{F8}-\u{2FF}\u{370}-\u{37D}\u{37F}-\u{1FFF}\u{200C}\u{200D}\u{2070}-\u{218F}\u{2C00}-\u{2FEF}\u{3001}-\u{D7FF}\u{F900}-\u{FDCF}\u{FDF0}-\u{FFFD}\u{10000}-\u{EFFFF}][-.0-9\u{B7}\u{300}-\u{36F}\u{203F}\u{2040}A-Z_a-z\u{C0}-\u{D6}\u{D8}-\u{F6}\u{F8}-\u{2FF}\u{370}-\u{37D}\u{37F}-\u{1FFF}\u{200C}\u{200D}\u{2070}-\u{218F}\u{2C00}-\u{2FEF}\u{3001}-\u{D7FF}\u{F900}-\u{FDCF}\u{FDF0}-\u{FFFD}\u{10000}-\u{EFFFF}]*$/u

/**
 * Whether the copy can keep an attribute or an element of this name, as it has no namespace: not
 * `@click`, `:class` or `x-on:click`, which pages that bind events in their HTML have, nor Word's `<o:p>`.
 */
export function xmlName(name: string): boolean {
  return XML_NAME.test(name)
}

/** A character XML can't hold: a control character but the tab and line breaks, half of a surrogate pair, U+FFFE and U+FFFF. */
const NOT_XML = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/u
const EVERY_NOT_XML = new RegExp(NOT_XML.source, 'gu')

/** Text as XML can hold it: each character it can't as U+FFFD, the replacement character, which shows where one was. */
export function xmlText(text: string): string {
  return NOT_XML.test(text) ? text.replace(EVERY_NOT_XML, '\u{FFFD}') : text
}
