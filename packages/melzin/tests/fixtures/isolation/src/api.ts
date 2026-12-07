export const label = (votes: number) => `${votes} votes`
export const vote = (votes: number) => fetch('/api/votes', { method: 'POST', body: String(votes) })
