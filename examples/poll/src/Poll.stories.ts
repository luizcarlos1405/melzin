import type { Meta, StoryObj } from 'melzin'
import Poll from './Poll.svelte'

const meta = { component: Poll } satisfies Meta<typeof Poll>
export default meta
type Story = StoryObj<typeof meta>

/** The approved design's sample content. */
export const AsDesigned: Story = {
  args: {
    question: 'What should we eat at the next team meetup?',
    options: [
      { id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '12', percent: '48%' },
      { id: 'tacos', label: 'Tacos', emoji: '🌮', votes: '9', percent: '36%' },
      { id: 'sushi', label: 'Sushi', emoji: '🍣', votes: '4', percent: '16%' },
    ],
    totalLabel: '25 votes',
  },
}

/** Nothing to vote on yet: the list says so, and the header drops its "Pick one". */
export const Empty: Story = {
  args: { ...AsDesigned.args, options: [], totalLabel: 'No votes yet' },
}

/** A single option still gets a whole row, and its share can be 100%. */
export const OneOption: Story = {
  args: {
    ...AsDesigned.args,
    options: [{ id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '12', percent: '100%' }],
    totalLabel: '12 votes',
  },
}

export const NoVotesYet: Story = {
  args: {
    ...AsDesigned.args,
    options: [
      { id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '0', percent: '0%' },
      { id: 'tacos', label: 'Tacos', emoji: '🌮', votes: '0', percent: '0%' },
      { id: 'sushi', label: 'Sushi', emoji: '🍣', votes: '0', percent: '0%' },
    ],
    totalLabel: 'No votes yet',
  },
}

export const CloseRace: Story = {
  args: {
    ...AsDesigned.args,
    options: [
      { id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '14', percent: '36%' },
      { id: 'tacos', label: 'Tacos', emoji: '🌮', votes: '13', percent: '33%' },
      { id: 'sushi', label: 'Sushi', emoji: '🍣', votes: '12', percent: '31%' },
    ],
    totalLabel: '39 votes',
  },
}

/** Shares of one and two digits: the buttons stay in line, and the rows keep the poll's order. */
export const Landslide: Story = {
  args: {
    ...AsDesigned.args,
    options: [
      { id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '2', percent: '4%' },
      { id: 'tacos', label: 'Tacos', emoji: '🌮', votes: '41', percent: '89%' },
      { id: 'sushi', label: 'Sushi', emoji: '🍣', votes: '3', percent: '7%' },
    ],
    totalLabel: '46 votes',
  },
}

/** Millions of votes, formatted by the host for the reader. */
export const ManyVotes: Story = {
  args: {
    ...AsDesigned.args,
    options: [
      { id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '1,284,031', percent: '28%' },
      { id: 'tacos', label: 'Tacos', emoji: '🌮', votes: '987,654', percent: '21%' },
      { id: 'sushi', label: 'Sushi', emoji: '🍣', votes: '2,345,678', percent: '51%' },
    ],
    totalLabel: '4,617,363 votes',
  },
}

export const LongQuestion: Story = {
  args: {
    ...CloseRace.args,
    question:
      "What should we eat at the next team meetup, keeping in mind that half the team is vegetarian, two people can't have gluten, and the venue only has a microwave and a very old toaster?",
  },
}

/** Six options, most with labels that wrap: on a phone, each row's share sits above its button for this. */
export const LongLabels: Story = {
  args: {
    ...CloseRace.args,
    options: [
      { id: 'pizza', label: 'Pizza from the wood-fired place on the corner', emoji: '🍕', votes: '8', percent: '25%' },
      { id: 'tacos', label: 'Tacos al pastor, with the extra-spicy salsa on the side', emoji: '🌮', votes: '11', percent: '34%' },
      { id: 'sushi', label: 'Sushi and sashimi platters for everyone to share', emoji: '🍣', votes: '3', percent: '9%' },
      { id: 'curry', label: 'Vegetable curry with rice, naan and a big bowl of raita', emoji: '🍛', votes: '9', percent: '28%' },
      { id: 'burgers', label: 'Burgers', emoji: '🍔', votes: '0', percent: '0%' },
      { id: 'salad', label: 'Something gluten-free that also works with a microwave and a very old toaster', emoji: '🥗', votes: '1', percent: '3%' },
    ],
    totalLabel: '32 votes',
  },
}

/** A label with no place to break, like a pasted link or a long name, wraps anywhere instead of widening the row. */
export const UnbrokenLabel: Story = {
  args: {
    ...AsDesigned.args,
    options: [
      { id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '12', percent: '48%' },
      { id: 'cafe', label: 'The café in Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch', emoji: '🥪', votes: '9', percent: '36%' },
      { id: 'sushi', label: 'Sushi', emoji: '🍣', votes: '4', percent: '16%' },
    ],
  },
}

/**
 * AsDesigned once a vote for Tacos has counted: the host shows the server's counts with it, one more
 * for Tacos, and marks it as your vote. Its row says so, and the header thanks you.
 */
export const AfterVoting: Story = {
  args: {
    ...AsDesigned.args,
    options: [
      { id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '12', percent: '46%' },
      { id: 'tacos', label: 'Tacos', emoji: '🌮', votes: '10', percent: '38%' },
      { id: 'sushi', label: 'Sushi', emoji: '🍣', votes: '4', percent: '15%' },
    ],
    totalLabel: '26 votes',
    votedId: 'tacos',
  },
}
