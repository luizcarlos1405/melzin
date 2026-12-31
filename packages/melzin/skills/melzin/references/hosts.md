# Hosts

A host is the app code that renders a view: it gets the data, turns it into the view's props, and handles the view's
callbacks. Everything a view can't do lives there: fetching, subscriptions, stores, routing, the clock and calls to
the server. A host has no stories, so the isolation rules don't apply to it, and it can import `$app/*`, `meteor/*`
or the app's own modules.

## Types that follow the view

The view's props are its contract. Read the types the host and the API use from the view, so a type check fails
when they part:

```ts
// src/contract.ts
import type { ComponentProps } from 'svelte'
import type Chores from './Chores.svelte'

/** All of the view's props: what its host gives it. */
export type ChoresProps = ComponentProps<typeof Chores>

/** What the API answers with: the props without the callbacks. */
export type ChoresData = Pick<ChoresProps, 'chores'>

/** What the form sends, and what POST /api/chores takes. */
export type NewChore = Parameters<ChoresProps['onadd']>[0]
```

## Props shaped for the screen

The host turns the app's data into what the view shows, with a plain function that's easy to test, so the view only
shows it:

```ts
// src/members.ts
import type { ComponentProps } from 'svelte'
import type MemberCard from './MemberCard.svelte'

type Card = ComponentProps<typeof MemberCard>['member']

export function toCard(member: { handle: string; name: string; title: string; city: string }): Card {
  const initials = member.name.split(' ').map((word) => word.charAt(0)).slice(0, 2).join('').toUpperCase()
  return { handle: member.handle, name: member.name, initials, role: `${member.title} · ${member.city}` }
}
```

Numbers, dates and labels are formatted there, in the reader's locale and time zone: `votes: '1,284,031'`,
`when: '3 days ago'`.

## A mount call

In a page of plain Svelte, built by Vite, Bun or another bundler, the page's script mounts the view with a `$state`
props object. Changing the object updates the view in place. The script is a `.svelte.ts` module, so it can use
`$state`:

```ts
// src/main.svelte.ts
import './app.css'
import { mount } from 'svelte'
import Chores from './Chores.svelte'
import type { ChoresData, ChoresProps } from './contract.ts'

async function request(url: string, init?: RequestInit): Promise<ChoresData> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${url}: HTTP ${response.status}`)
  return (await response.json()) as ChoresData
}

function post(url: string, body: unknown): Promise<ChoresData> {
  return request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}

const props = $state<ChoresProps>({
  ...(await request('/api/chores')),
  // Each settles once the answer is in the props, so the view shows a change only once it happened
  ontoggle: async (change) => {
    Object.assign(props, await post('/api/chores/toggle', change))
  },
  onadd: async (chore) => {
    Object.assign(props, await post('/api/chores', chore))
  },
})

mount(Chores, { target: document.querySelector('#chores')!, props })
```

- A callback that rejects tells the view it failed, so the view can say so.
- When answers can arrive out of order, send one change at a time, or keep only the newest answer, so a late one
  doesn't put back what a newer one changed.
- The page loads the same global styles as `melzin.preview.ts`, and before the view, so the view looks as it does on the
  canvas: of two rules alike, the one loaded last wins.

## A SvelteKit page

The page is the host. Its `load` gets the data, and `+page.svelte` gives it to the view with the callbacks:

```ts
// src/routes/members/+page.server.ts
import { listMembers } from '$lib/server/members'
import { toCard } from '$lib/members'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async () => ({ members: (await listMembers()).map(toCard) })
```

```svelte
<!-- src/routes/members/+page.svelte -->
<script lang="ts">
  import { invalidateAll } from '$app/navigation'
  import { resolve } from '$app/paths'
  import MemberList from '$lib/MemberList.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()

  // The links, made where the routes are known
  const members = $derived(
    data.members.map((member) => ({ ...member, href: resolve('/members/[handle]', { handle: member.handle }) })),
  )

  async function follow({ handle }: { handle: string }) {
    const response = await fetch(`/api/members/${handle}/follow`, { method: 'POST' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    await invalidateAll() // loads the page's data again, and the view shows it
  }
</script>

<MemberList {members} onfollow={follow} />
```

The view stays under `src/lib/`, with its stories beside it, and imports nothing from `$app/*`. A SvelteKit project
needs a small Melzin config for its `static/` folder, and for `$lib` in SvelteKit 2 ([setup.md](setup.md)).

## Views inside views

A view can render other views, like a list that renders its rows, and gives them their props and its own callbacks.
Only the outermost one has a host. Each view that has its own stories is checked on its own too.

## Meteor

In a Meteor app, the host is a component that subscribes and calls the methods, and renders the view with what it
gets. The view never imports `meteor/*`, so the canvas needs no Meteor running.
