// Type tests for story files: `bun run typecheck` checks this file, and nothing runs it. An expected
// error comment marks each story the type checker has to reject. A .svelte file's default export is
// a `Component<Props>`, which is what `Poll` declares here.

import type { Component, Snippet } from 'svelte'
import type { Meta, Preview, StoryObj } from '../src/index.ts'

interface PollProps {
  question: string
  options: { id: string; label: string }[]
  online?: boolean
  onvote: (event: { optionId: string }) => void
  onclose?: () => void
}
declare const Poll: Component<PollProps>
declare const Wrapper: Component<{ children?: Snippet }>

const meta = {
  component: Poll,
  args: { question: 'Lunch?' },
} satisfies Meta<typeof Poll>
export default meta
type Story = StoryObj<typeof meta>

// What the default export sets, and the callbacks, are optional; the other required props aren't.
export const Typical: Story = { args: { options: [] } }
export const Everything: Story = { args: { options: [{ id: 'a', label: 'A' }], online: true, onvote: ({ optionId }) => void optionId } }
// @ts-expect-error `options` is required, and neither the default export nor the story sets it
export const NoArgs: Story = {}
// @ts-expect-error `options` is required
export const EmptyArgs: Story = { args: {} }

export const WrongType: Story = {
  // @ts-expect-error `question` is a string
  args: { options: [], question: 42 },
}
export const UnknownProp: Story = {
  // @ts-expect-error Poll has no prop `nope`
  args: { options: [], nope: true },
}
export const WrongCallback: Story = {
  args: {
    options: [],
    // @ts-expect-error `onvote` gets `{ optionId: string }`
    onvote: (event: { id: number }) => void event,
  },
}

export const Played: Story = {
  args: { options: [] },
  play: async ({ canvas, userEvent, args, step, canvasElement }) => {
    await step('vote', async () => {
      await userEvent.click(canvas.getByRole('button', { name: 'Vote' }))
    })
    args.onvote({ optionId: 'a' })
    canvasElement.querySelector('h1')
    // @ts-expect-error `question` is a string
    args.question.toFixed()
  },
}

export const Decorated: Story = {
  name: 'With decorators',
  args: { options: [] },
  decorators: [(story) => story(), () => Wrapper, () => ({ Component: Wrapper, props: {} }), (story, { args }) => story({ args: { ...args, question: 'Changed' } })],
  now: '2030-01-01T00:00:00Z',
  timeZone: 'America/Sao_Paulo',
  parameters: { layout: 'centered' },
}

export const BadClock: Story = {
  args: { options: [] },
  // @ts-expect-error the frozen clock takes a Date, a string or milliseconds
  now: true,
}

export const BadTimeZone: Story = {
  args: { options: [] },
  // @ts-expect-error a time zone is a name, not hours from UTC
  timeZone: -3,
}

// What the app sends at most, by the args' names, and the paths in them.
export const Limited: Story = { args: { options: [] }, limits: { question: 80, options: [2, 8], 'options[].label': 30, online: 'fixed' } }
export const AllFixed: Story = { args: { options: [] }, limits: 'fixed' }
export const UnknownLimit: Story = {
  args: { options: [] },
  // @ts-expect-error Poll has no prop `questoin`
  limits: { questoin: 80 },
}
export const UnknownPath: Story = {
  args: { options: [] },
  // @ts-expect-error Poll has no prop `rows`
  limits: { 'rows[].label': 80 },
}
export const BadLimit: Story = {
  args: { options: [] },
  // @ts-expect-error a limit is the most, the least and the most, or 'fixed'
  limits: { question: 'short' },
}

// The default export is checked against the props too.
export const badMeta = {
  component: Poll,
  // @ts-expect-error `question` is a string
  args: { question: 1 },
} satisfies Meta<typeof Poll>
export const badLimits = {
  component: Poll,
  // @ts-expect-error Poll has no prop `title`
  limits: { title: 25 },
} satisfies Meta<typeof Poll>

// When the default export sets every required prop, a story needs no args.
const complete = { component: Poll, args: { question: 'Lunch?', options: [] }, timeZone: 'UTC', limits: { question: 80 } } satisfies Meta<typeof Poll>
export const NoneNeeded: StoryObj<typeof complete> = {}

// StoryObj of a component: every required prop but the callbacks.
export const Direct: StoryObj<typeof Poll> = { args: { question: 'Lunch?', options: [] } }
// @ts-expect-error `question` and `options` are required
export const DirectMissing: StoryObj<typeof Poll> = { args: {} }

export const preview = {
  args: { tone: 'warm' },
  decorators: [() => Wrapper],
  parameters: { greeting: 'Hello' },
  context: ({ parameters }) => new Map([['greeting', parameters.greeting ?? 'Hello']]),
  timeZone: 'America/Sao_Paulo',
} satisfies Preview

export const contextObject = { context: { greeting: 'Hi', [Symbol.for('theme')]: 'dark' } } satisfies Preview
