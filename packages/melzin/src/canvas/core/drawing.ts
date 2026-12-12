// What an image of a page changes in the page's copy, decided without the page. The browser draws a
// design as an image from a copy of its page in an SVG <foreignObject> (client/picture.ts): a document
// of its own, in XML, which reads nothing it can't parse, and whose root is the <svg>, not the page's
// <html>. So the copy holds what the page's CSS asks of the page in attributes that CSS can match
// instead. Pure: the page is read in the browser, and this says what to write.

/** On the copy of the page's <html>, which `:root` means in the page's CSS. */
export const ROOT = 'data-melzin-root'
/** On the copies of the custom elements the page had defined: in an image, none is. */
export const DEFINED = 'data-melzin-defined'

/** The pseudo-classes of the page's CSS an image can't match, and what matches the same elements in the copy, with the same weight. */
const STATES: Record<string, string> = {
  root: `[${ROOT}]`,
  defined: `:is(:defined, [${DEFINED}])`,
}

/** A string, an unquoted url() or a comment, which stay as they are; or one of STATES, not escaped. */
const IN_CSS = /"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|\burl\(\s*[^\s"')][^)]*\)|\/\*[\s\S]*?\*\/|(?<!\\):(root|defined)(?![\w-])/gi

/**
 * The page's CSS for its copy: the pseudo-classes an image can't match as the attributes the copy
 * has in their place. In an image `:root` is the <svg>, so `:root[data-theme="dark"]` would never
 * match, and no custom element is defined. Strings, url()s and comments stay as they are.
 */
export function imageCss(css: string): string {
  return css.replace(IN_CSS, (whole, state: string | undefined) => (state === undefined ? whole : STATES[state.toLowerCase()]!))
}

/**
 * The style of the <foreignObject>, which the copy of the page's root inherits from: the font size a
 * page's root inherits, `medium`, as that keyword. Inherited from the <svg>, the size would be the
 * page's root's in px: a percentage on the root would count twice, and monospace text, which a browser
 * shows at 13 px when the size comes from the keyword, would be 16 px.
 */
export const FOREIGN_OBJECT_STYLE = 'font-size: medium !important'

/**
 * The style of the image's <svg>, its root, which the page's rules for `svg` and `*` would style too
 * (a colour for icons would be the whole page's, an opacity would fade it all): reset, with the font
 * size the page's root has, which `rem` is a share of.
 */
export function svgRootStyle(fontSize: string): string {
  return `all: initial !important; font-size: ${fontSize} !important`
}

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
