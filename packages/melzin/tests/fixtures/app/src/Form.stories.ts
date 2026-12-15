import type { Meta, StoryObj } from 'melzin'
import Form from './Form.svelte'

const meta = { component: Form } satisfies Meta<typeof Form>
export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = {}

export const Filled: Story = {
  play: async ({ canvas, userEvent, step }) => {
    await step('type an address', async () => {
      await userEvent.type(canvas.getByLabelText('Email'), 'ana@example.com')
    })
    await step('subscribe', async () => {
      await userEvent.click(canvas.getByRole('button', { name: 'Subscribe' }))
    })
  },
}

/** A story that sets a callback keeps it: it runs, and the frame logs it as it does an unset one. */
export const OwnCallback: Story = {
  args: {
    onsubmit: ({ email }) => {
      ;(window as unknown as { submitted: string }).submitted = email
    },
  },
  play: Filled.play,
}

export const FailingPlay: Story = {
  play: async ({ canvas }) => {
    canvas.getByRole('button', { name: 'Unsubscribe' })
  },
}
