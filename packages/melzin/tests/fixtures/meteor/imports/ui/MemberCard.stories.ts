import type { Meta, StoryObj } from 'melzin'
import MemberCard from '/imports/ui/MemberCard.svelte'

const meta = {
  component: MemberCard,
  args: { member: { handle: 'ana', name: 'Ana Souza' } },
} satisfies Meta<typeof MemberCard>

export default meta
type Story = StoryObj<typeof meta>

export const AsDesigned: Story = {}
export const Following: Story = { args: { following: true } }
export const LongName: Story = { args: { member: { handle: 'maria', name: 'Maria Aparecida dos Santos Albuquerque' } } }
