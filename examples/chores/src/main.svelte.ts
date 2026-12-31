// The page's client, and the view's host (decision 4): it mounts Chores with a $state props object,
// posts what the view sends to the API, and shows the chores each answer has. A .svelte.ts module, so
// it can use $state.

// Before the views, so that of two rules alike theirs wins, as in their stories' frames
import './app.css'
import { mount } from 'svelte'
import Chores from './Chores.svelte'
import type { ChoresData, ChoresProps } from './contract.ts'

async function request(url: string, init?: RequestInit): Promise<ChoresData> {
  // After 10 seconds without an answer it fails, so the view can say so rather than wait for good.
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${url}: HTTP ${response.status}`)
  return (await response.json()) as ChoresData
}

async function main(): Promise<void> {
  const target = document.getElementById('chores')
  if (target === null) throw new Error('index.html has no #chores')

  const props = $state<ChoresProps>({
    ...(await request('/api/chores')),
    ontoggle: (change) => send('/api/chores/toggle', change),
    onadd: (chore) => send('/api/chores', chore),
  })
  mount(Chores, { target, props })

  // One at a time, in the order the view sent them: each answer has all the chores, so an answer that
  // came late would put back what a newer one changed.
  let last: Promise<void> = Promise.resolve()
  function send(url: string, body: unknown): Promise<void> {
    const sent = last.then(async () => {
      Object.assign(props, await request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }))
    })
    // The view says that it failed, and the console why. Then the chores as the server has them now,
    // since it may have lost some, as in a restart. The next one goes out after that.
    last = sent.catch(async (error: unknown) => {
      console.error('[chores]', error)
      Object.assign(props, await request('/api/chores').catch(() => undefined))
    })
    return sent
  }
}

main().catch((error: unknown) => {
  console.error(error)
  const alert = document.createElement('p')
  alert.setAttribute('role', 'alert')
  alert.style.cssText =
    'box-sizing:border-box;width:calc(100% - 2rem);max-width:34rem;margin:2rem auto;padding:0.75rem 1rem;border-radius:0.75rem;background:#fee2e2;color:#991b1b;font-size:0.875rem'
  alert.textContent = `The chores couldn't load: ${error instanceof Error ? error.message : String(error)}`
  document.body.append(alert)
})
