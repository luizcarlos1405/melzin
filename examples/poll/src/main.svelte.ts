// The page's client, and the views' host (decision 4): it mounts Header, and Poll with a $state props
// object, which it updates with each vote's answer and with a refresh every 3 s, and it posts each
// vote the view sends to the API, marking it as the reader's once it has counted. A .svelte.ts module,
// so it can use $state.

// Before the views, so that of two rules alike theirs wins, as in their stories' frames
import './app.css'
import { mount } from 'svelte'
import type { PollData, PollProps, Vote } from './contract.ts'
import Header from './Header.svelte'
import Poll from './Poll.svelte'
import { isAtLeastAsNew, readRevision, REVISION_HEADER, type Revision } from './revision.ts'

/** How often to pick up other people's votes. */
const REFRESH_MS = 3000

function element(id: string): HTMLElement {
  const found = document.getElementById(id)
  if (found === null) throw new Error(`index.html has no #${id}`)
  return found
}

/** An answer of the API: what the view shows, and which counts those are. */
interface Answer {
  data: PollData
  revision: Revision
}

async function request(url: string, init?: RequestInit): Promise<Answer> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  const asked = `${init?.method ?? 'GET'} ${url}`
  if (!response.ok) throw new Error(`${asked}: HTTP ${response.status}`)
  const revision = readRevision(response.headers.get(REVISION_HEADER))
  if (revision === undefined) throw new Error(`${asked}: no ${REVISION_HEADER} header`)
  return { data: (await response.json()) as PollData, revision }
}

async function main(): Promise<void> {
  // A static view, with no props.
  mount(Header, { target: element('header') })

  const first = await request('/api/poll')
  const props = $state<PollProps>({
    ...first.data,
    // None of the reader's votes has counted yet.
    votedId: undefined,
    onvote: (vote: Vote) => void send(vote),
  })
  mount(Poll, { target: element('poll'), props })

  // An answer shows only if its counts are at least as new as those showing, by the server's own
  // count, whatever order the answers arrive in: a slow refresh never overwrites a newer vote's
  // answer, and a vote's answer still shows after a refresh that overtook it.
  let showing = first.revision
  function show({ data, revision }: Answer): void {
    if (!isAtLeastAsNew(revision, showing)) return
    // A server that started again has forgotten every vote, the reader's too.
    if (revision.started !== showing.started) props.votedId = undefined
    showing = revision
    Object.assign(props, data)
  }

  // Votes are numbered as they're sent, so a late answer to an older vote doesn't move the mark off a
  // newer one.
  let sent = 0
  let marked = 0

  // The view's payload, posted as it is. Only once the server has counted it does the view mark it as
  // the reader's vote, so a vote that fails never shows as theirs, not even for a moment.
  async function send(vote: Vote): Promise<void> {
    const number = ++sent
    try {
      const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(vote) }
      show(await request('/api/poll/votes', init))
      if (number > marked) {
        marked = number
        props.votedId = vote.optionId
      }
    } catch (error) {
      console.error('[poll] the vote failed:', error)
    }
  }

  setInterval(async () => {
    try {
      show(await request('/api/poll'))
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
