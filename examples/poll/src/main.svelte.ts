// The page's client, and the views' host (decision 4): it mounts Header, and Poll with a $state props
// object, which it updates with each vote's answer and with a refresh every 3 s, and it posts each
// vote the view sends to the API, marking it as the reader's once it has counted. A .svelte.ts module,
// so it can use $state.

import { mount } from 'svelte'
import type { PollData, PollProps, Vote } from './contract.ts'
import Header from './Header.svelte'
import Poll from './Poll.svelte'
import './app.css'

/** How often to pick up other people's votes. */
const REFRESH_MS = 3000

function element(id: string): HTMLElement {
  const found = document.getElementById(id)
  if (found === null) throw new Error(`index.html has no #${id}`)
  return found
}

async function request(url: string, init?: RequestInit): Promise<PollData> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${url}: HTTP ${response.status}`)
  return (await response.json()) as PollData
}

async function main(): Promise<void> {
  // A static view, with no props.
  mount(Header, { target: element('header') })

  const props = $state<PollProps>({
    ...(await request('/api/poll')),
    // None of the reader's votes has counted yet.
    votedId: undefined,
    onvote: (vote: Vote) => void send(vote),
  })
  mount(Poll, { target: element('poll'), props })

  // Each answer is numbered when it's asked for, and shows only if it's newer than the one showing,
  // so a slow refresh never overwrites a newer vote's answer.
  let asked = 0
  let showing = 0
  function show(answer: number, data: PollData): void {
    if (answer < showing) return
    showing = answer
    Object.assign(props, data)
  }

  // The view's payload, posted as it is. Only once the server has counted it does the view mark it as
  // the reader's vote, so a vote that fails never shows as theirs, not even for a moment.
  async function send(vote: Vote): Promise<void> {
    const answer = ++asked
    try {
      const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(vote) }
      show(answer, await request('/api/poll/votes', init))
      props.votedId = vote.optionId
    } catch (error) {
      console.error('[poll] the vote failed:', error)
    }
  }

  setInterval(async () => {
    const answer = ++asked
    try {
      show(answer, await request('/api/poll'))
    } catch (error) {
      console.warn('[poll] the refresh failed:', error)
    }
  }, REFRESH_MS)
}

main().catch((error: unknown) => {
  console.error(error)
  const alert = document.createElement('p')
  alert.setAttribute('role', 'alert')
  alert.style.cssText =
    'box-sizing:border-box;width:calc(100% - 2rem);max-width:32rem;margin:2rem auto;padding:0.75rem 1rem;border-radius:0.75rem;background:#fee2e2;color:#991b1b;font-size:0.875rem'
  alert.textContent = `The poll couldn't load: ${error instanceof Error ? error.message : String(error)}`
  document.body.append(alert)
})
