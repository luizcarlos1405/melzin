// Decorators stack like Storybook's: the story's own innermost, then the file's, then the preview's.
import type { Decorator, Meta, StoryObj } from 'melzin'
import Label from './Label.svelte'
import Wrapper from './Wrapper.svelte'

const wrap =
  (name: string): Decorator =>
  () => ({ Component: Wrapper, props: { name } })

const meta = {
  component: Label,
  args: { text: 'Hello' },
  decorators: [wrap('file')],
} satisfies Meta<typeof Label>
export default meta
type Story = StoryObj<typeof meta>

export const Stacked: Story = { decorators: [wrap('story inner'), wrap('story outer')] }

/** A decorator that returns the story it gets leaves it as it is. */
export const PassedThrough: Story = { decorators: [(story) => story()] }

/** A decorator can render its story with other args. */
export const NewArgs: Story = { decorators: [(story, { args }) => story({ args: { ...args, text: 'From a decorator' } })] }

/** A bare component is a decorator too. */
export const BareComponent: Story = { decorators: [() => Wrapper] }
