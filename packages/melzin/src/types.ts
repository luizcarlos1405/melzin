// The types of story files and of the preview file, shaped like Storybook's for Svelte, so a file
// written for one works in the other. `StoryObj<typeof meta>` checks a story's args against its
// component's props: what the default export doesn't set, the story has to.

import type { BoundFunctions, queries } from '@testing-library/dom'
import type { UserEvent } from '@testing-library/user-event'
import type { Component, ComponentProps } from 'svelte'
import type { Limit } from './hostile/limits.ts'

/** Any Svelte 5 component. */
export type AnyComponent = Component<any, any, any>

/** A story's args: the props its component gets. */
export type Args = Record<string, any>

/**
 * The instant a frame's frozen clock shows, to `Date.now()`, `new Date()` and `Temporal.Now`: a Date,
 * an ISO string like '2030-05-01T08:00:00Z', or milliseconds. Every frame has one. Default:
 * 2026-01-15T12:00:00Z.
 */
export type Now = Date | string | number

export type { Limit }

/**
 * What the app sends the view at most: how many characters in a text, or items in a list, by its path in the
 * args. `melzin check` holds the view to them, where it would look for how much the view holds by itself:
 *
 *     limits: { title: 80, options: [2, 10], 'options[].label': 40, icon: 'fixed' }
 *
 * A number is the most, a pair the least and the most, and `'fixed'` says that it, and what's in it, is
 * always as the story has it. `limits: 'fixed'` says so of every arg. The numbers are what the app lets
 * through, like the most its form takes, rather than what the view was found to hold.
 */
export type Limits<TArgs = Args> = 'fixed' | { [Path in ArgPath<keyof TArgs & string>]?: Limit }
type ArgPath<TName extends string> = TName | `${TName}[${string}` | `${TName}.${string}`

/** A story's parameters, merged deeply from the preview file, the default export and the story. */
export interface Parameters {
  [name: string]: unknown
}

/** A component to render, with its props: what a story renders, and what a decorator wraps it in. */
export interface StoryResult {
  Component?: AnyComponent
  props?: Record<string, any>
}

/** What a story or a decorator knows about the story being rendered. */
export interface StoryContext<TArgs = Args> {
  /** Storybook's id for the story, like `components-poll--as-designed`. */
  id: string
  /** The story's name, like "As Designed". */
  name: string
  /** The story file's title: its `title`, or its path without `.stories.ts`. */
  title: string
  /**
   * The props the component gets, as deep state. A callback the story doesn't set, an `on…` prop, reads
   * as a logger, so the view's callbacks show up in the frame instead of failing, and one it sets is
   * logged before it runs. An optional one the view asks about, as `{#if ondelete}` does, isn't there
   * unless the story sets it.
   */
  args: TArgs
  parameters: Parameters
  component: AnyComponent
  /** The element the story renders into. */
  canvasElement: HTMLElement
  /** Always `'story'`; Storybook also has docs pages. */
  viewMode: 'story'
  /** Storybook's globals, loaders and arg types aren't used by Melzin, so these stay empty. */
  globals: Record<string, any>
  loaded: Record<string, any>
  argTypes: Record<string, any>
  /** Aborted when the frame goes away. */
  abortSignal: AbortSignal
}

/** What a `play` function gets: the story's context, plus what it needs to act on the story. */
export interface PlayContext<TArgs = Args> extends StoryContext<TArgs> {
  /** Testing Library's queries, bound to the story's element: `canvas.getByRole('button')`. */
  canvas: BoundFunctions<typeof queries>
  /** Testing Library's user-event, set up for this story: `await userEvent.click(button)`. */
  userEvent: UserEvent
  /** Runs part of a `play` function under a label, as Storybook's `step` does. */
  step: (label: string, play: (context: PlayContext<TArgs>) => unknown) => Promise<void>
  /**
   * Gives the view new args, as a parent that passes new props does: `await updateArgs({ count: 2 })`.
   * The view keeps its own state, and the promise resolves once the page shows the change. Melzin's own;
   * Storybook has `useArgs`.
   */
  updateArgs: (changes: Partial<TArgs>) => Promise<void>
  /** Puts the args named, or all of them, back as the story set them. */
  resetArgs: (names?: (keyof TArgs & string)[]) => Promise<void>
  context: PlayContext<TArgs>
}

/** Steps that bring a story to the state it shows, run after it mounts. */
export type PlayFunction<TArgs = Args> = (context: PlayContext<TArgs>) => unknown

/** The story a decorator wraps. Calling it renders that story, with changed context if given. */
export type StoryFunction<TArgs = Args> = (update?: { args?: TArgs; parameters?: Parameters }) => StoryResult

/**
 * Wraps a story, as Storybook's Svelte decorators do: return a component (it gets the story as its
 * `children`), `{ Component, props }`, or what calling `story()` returned, to leave the story as it is.
 */
export type Decorator<TArgs = Args> = (story: StoryFunction<TArgs>, context: StoryContext<TArgs>) => AnyComponent | StoryResult

type OneOrMany<T> = T | T[]

/** What a story file's default export can set, as in Storybook's `Meta`. */
export interface ComponentAnnotations<TArgs = Args, TComponent extends AnyComponent = AnyComponent> {
  /** The component its stories render. */
  component?: TComponent
  /** Where its stories go; by default, the file's path without `.stories.ts`. */
  title?: string
  id?: string
  /** Args every story in the file starts from. */
  args?: Partial<TArgs>
  /** The instant the frozen clock shows in the file's stories, unless a story says otherwise. */
  now?: Now
  /** The time zone of the file's stories, like 'America/Sao_Paulo', unless a story says otherwise. */
  timeZone?: string
  /** What the app sends the view at most, like `{ title: 80, options: [2, 10] }`, for `melzin check`. */
  limits?: Limits<TArgs>
  /**
   * The sizes its stories show at on the canvas, by name, like `['mobile', 'desktop']`; every size by
   * default. Written in place: the canvas reads it without running the file.
   */
  sizes?: string[]
  /** The themes its stories show in on the canvas, like `['light']`; every theme by default. Written in place. */
  themes?: string[]
  /** `layout: 'fullscreen'`: its stories fill each size's height, like pages. Otherwise each is as tall as it renders. */
  parameters?: Parameters
  decorators?: OneOrMany<Decorator<TArgs>>
  /** Runs after each story of the file mounts, unless the story has its own. */
  play?: PlayFunction<TArgs>
  /** Which named exports are stories: export names, or a pattern. Every named export, by default. */
  includeStories?: string[] | RegExp
  /** Named exports that aren't stories, such as sample data: export names, or a pattern. */
  excludeStories?: string[] | RegExp
  tags?: string[]
  /** Storybook's arg types, for its controls. Melzin doesn't read them. */
  argTypes?: Partial<Record<keyof TArgs, unknown>> & Record<string, unknown>
}

interface BaseStoryAnnotations<TArgs> {
  /** Its name, when it isn't the export's name in words. */
  name?: string
  /** The instant the frozen clock shows. */
  now?: Now
  /**
   * The time zone of the story's local times, on every machine: an IANA name like 'America/Sao_Paulo',
   * or 'UTC'. Default: the machine's. Written in place, its files run in it too.
   */
  timeZone?: string
  /** What the app sends the view at most, as this story shows it. */
  limits?: Limits<TArgs>
  /** The sizes it shows at on the canvas, instead of its file's, like `['mobile']`. Written in place. */
  sizes?: string[]
  /** The themes it shows in on the canvas, instead of its file's, like `['dark']`. Written in place. */
  themes?: string[]
  /** `layout: 'fullscreen'`: it fills each size's height, like a page. Otherwise it's as tall as it renders. */
  parameters?: Parameters
  decorators?: OneOrMany<Decorator<TArgs>>
  play?: PlayFunction<TArgs>
  tags?: string[]
  argTypes?: Partial<Record<keyof TArgs, unknown>> & Record<string, unknown>
}

/**
 * A story object (CSF 3). When `TRequiredArgs` still has required props, `args` has to give them;
 * otherwise `args` is optional.
 */
export type StoryAnnotations<TArgs = Args, TRequiredArgs = Partial<TArgs>> = BaseStoryAnnotations<TArgs> &
  ({} extends TRequiredArgs ? { args?: TRequiredArgs } : { args: TRequiredArgs })

/** The `on…` props that take a function: a story can leave these out, since one the view requires gets a logger. */
export type CallbackProps<TProps> = {
  [K in keyof TProps]-?: K extends `on${string}` ? (NonNullable<TProps[K]> extends (...args: any[]) => any ? K : never) : never
}[keyof TProps]

type Simplify<T> = { [K in keyof T]: T[K] } & {}
type SetOptional<T, K extends keyof T> = Simplify<Omit<T, K> & Partial<Pick<T, K>>>

/**
 * A story file's default export. `Meta<typeof Poll>` types its args as `Poll`'s props:
 *
 *     const meta = { component: Poll, args: { question: 'Lunch?' } } satisfies Meta<typeof Poll>
 *     export default meta
 */
export type Meta<TComponentOrArgs = Args> = TComponentOrArgs extends AnyComponent
  ? ComponentAnnotations<ComponentProps<TComponentOrArgs>, TComponentOrArgs>
  : ComponentAnnotations<TComponentOrArgs>

/**
 * A story. `StoryObj<typeof meta>` makes a story give every required prop that the default export's
 * args don't, except callbacks:
 *
 *     type Story = StoryObj<typeof meta>
 *     export const Empty: Story = { args: { options: [] } }
 */
export type StoryObj<TMetaOrComponentOrArgs = Args> = TMetaOrComponentOrArgs extends {
  component: infer C
  args?: infer Defaults
}
  ? C extends AnyComponent
    ? StoryAnnotations<
        ComponentProps<C>,
        SetOptional<ComponentProps<C>, Extract<keyof ComponentProps<C>, keyof Defaults> | CallbackProps<ComponentProps<C>>>
      >
    : never
  : TMetaOrComponentOrArgs extends AnyComponent
    ? StoryAnnotations<ComponentProps<TMetaOrComponentOrArgs>, SetOptional<ComponentProps<TMetaOrComponentOrArgs>, CallbackProps<ComponentProps<TMetaOrComponentOrArgs>>>>
    : StoryAnnotations<TMetaOrComponentOrArgs>

/** Svelte contexts for every story: a `Map`, or an object whose keys are the context keys. */
export type ContextEntries = Map<unknown, unknown> | Record<string | symbol, unknown>

/**
 * The preview file's default export, like Storybook's `preview.ts`: what every story gets. It's also
 * where the app's global styles and fonts are imported.
 */
export interface Preview {
  /** Args every story starts from. */
  args?: Args
  /** The instant the frozen clock shows in every story, unless a story or its file says otherwise. */
  now?: Now
  /** The time zone of every story, like 'America/Sao_Paulo', unless a story or its file says otherwise. */
  timeZone?: string
  /** `layout: 'fullscreen'`: every story fills each size's height, unless its file or itself says another layout. */
  parameters?: Parameters
  /** Decorators around every story, outside the story file's own. */
  decorators?: OneOrMany<Decorator>
  /**
   * Svelte contexts the stories' components can read with `getContext`: entries, or a function of
   * the story that returns them, to vary them with its parameters. Melzin's own; Storybook ignores it.
   */
  context?: ContextEntries | ((context: StoryContext) => ContextEntries)
  tags?: string[]
  argTypes?: Record<string, unknown>
}
