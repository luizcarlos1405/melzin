// What the analyzer reads in a view's file, in words that know no framework: its props, callbacks
// and snippets, the types they use, its imports and its stage. The catalog lists it, and another
// framework's analyzer would fill in the same shapes (decision 11).

/** The stages a design goes through, as decision 3 reads them from the view's file. */
export type Stage = 1 | 2 | 3
export const STAGES = { 1: 'exploration', 2: 'states', 3: 'contracts' } as const satisfies Record<Stage, string>

/** Prop names Melzin treats as callbacks, as client/callbacks.ts' CALLBACK_PROP: `on` and then a letter. */
export const CALLBACK_NAME = /^on[A-Za-z]/

export interface PropInfo {
  name: string
  /** Its type, as written: 'readonly PollOption[]'. None: the view doesn't say. */
  type?: string
  /** It can be left out: its type says so (`?`), or, with no type, it has a default or the view asks about it. */
  optional: boolean
  /** Its default, as written: "'Untitled'". */
  default?: string
  /** It can be bound, so a parent can write `bind:value`. */
  bindable?: boolean
  /**
   * A callback the view looks or works another way without: it asks about it, like a Delete button that only
   * shows with `ondelete`, or its default does something in its place.
   */
  askedAbout?: boolean
  /** Its doc comment's text, on one line. */
  doc?: string
}

/** A type the props use, declared in the view's file. */
export interface TypeInfo {
  name: string
  /** On one line, without its comments: 'interface PollOption { id: string; label: string }'. */
  text: string
  /** Its members, with their docs, when it's an object's type. */
  members?: PropInfo[]
}

export interface ImportInfo {
  /** As written: '@lucide/svelte', './Avatar.svelte'. */
  specifier: string
  /** The names it binds, as written: 'Avatar' (a default import), 'Heart', 'Heart as HeartIcon', '* as Icons', 'type Props'. */
  names: string[]
}

export interface ViewInfo {
  file: string
  /** The script's language; none: the view has no script. */
  language: 'ts' | 'js' | 'none'
  /** Its type parameters, as its script says them: 'T extends { id: string }'. */
  generics?: string
  /** The props, without the callbacks and the snippets. */
  props: PropInfo[]
  /** `on*` props whose type is a function, or isn't known to be anything else (CALLBACK_NAME). */
  callbacks: PropInfo[]
  /** children, and other props typed Snippet or rendered with {@render}. */
  snippets: PropInfo[]
  /** The name of a ...rest prop. */
  rest?: string
  /**
   * What the props also take that isn't listed prop by prop, as written: the types they extend or
   * intersect that aren't declared in the file, like 'HTMLButtonAttributes', and index signatures.
   */
  extends: string[]
  /** The interfaces and types declared in the file that the props use. */
  types: TypeInfo[]
  imports: ImportInfo[]
  /** <svg> elements in the markup, not counting one inside another. */
  svgs: number
  /** What the analyzer couldn't read, a sentence each, rather than a guess at it. */
  unread: string[]
  /** No props: 1 (exploration). Props: 2 (states). Callbacks: 3 (contracts). */
  stage: Stage
}

/** The rules, by the names ESLint and `melzin check` call them, after `melzin/`. The README says what each is for. */
export const RULES = [
  'typed-props',
  'callback-object',
  'link-props',
  'no-app-imports',
  'no-network',
  'no-storage',
  'no-location',
  'no-clock',
  'no-random',
  'no-machine-locale',
  'no-outer-styles',
  'each-key',
  'no-svelte-4',
] as const
export type RuleName = (typeof RULES)[number]

/** What breaks a rule in a file. */
export interface Finding {
  rule: RuleName
  /** Its place in the file's text. */
  start: number
  end: number
  /** What's wrong, why, and what to write instead: full sentences, on one line. */
  message: string
}

/** An icon package made for the views' framework. */
export interface IconPackage {
  /** The name views import it by: '@lucide/svelte'. */
  name: string
  /** Names it exports that draw no icon of their own, like an Icon that takes the icon as a prop. */
  helpers?: readonly string[]
}

/** What the analyzer says when it can't read the view at all: it isn't one it reads, or it doesn't parse. */
export interface ViewProblem {
  problem: string
}

/**
 * A view's stage, from what it takes: decision 3. `unnamed`: it takes props the analyzer couldn't
 * name, so it's past exploration whatever they are.
 */
export function stageOf(view: Pick<ViewInfo, 'props' | 'callbacks' | 'snippets' | 'rest' | 'extends'>, unnamed = false): Stage {
  if (view.callbacks.length > 0) return 3
  return unnamed || view.props.length > 0 || view.snippets.length > 0 || view.rest !== undefined || view.extends.length > 0 ? 2 : 1
}

/**
 * The `on…` props a view doesn't get from a story that doesn't set them, where a frame gives it a logger for
 * any other: those that aren't callbacks, and the callbacks the view asks about and a host can leave out.
 */
export function leftOut({ props, callbacks, snippets }: Pick<ViewInfo, 'props' | 'callbacks' | 'snippets'>): string[] {
  const others = [...props, ...snippets].filter((prop) => CALLBACK_NAME.test(prop.name))
  const asked = callbacks.filter((callback) => callback.askedAbout && callback.optional)
  return [...others, ...asked].map((prop) => prop.name)
}
