import Poll from './Poll.svelte'

export default { component: Poll, args: { question: 'Lunch at noon?', all: '/polls', onvote() {} } }

export const Default = {}
