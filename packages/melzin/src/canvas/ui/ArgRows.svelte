<!--
  The members of an object among a story's args, set or not, a row for each (ArgRow.svelte): under the
  object's own row, or in the item of a list that's open (ArgItems.svelte). One that tells what kind of
  object it is makes it another, which has back what it had when it was that kind last.
-->
<script lang="ts">
  import { withMember, type Known } from '../core/args.ts'
  import type { Json } from '../core/json.ts'
  import { membersOf, type ArgShape, type Member } from '../core/shapes.ts'
  import ArgRow from './ArgRow.svelte'

  interface Props {
    object: { readonly [name: string]: Json }
    /** What it can be. */
    shape: ArgShape
    /** What else its members' controls go by. */
    known: Known
    /** What it's to be. */
    onEdit: (edit: { value: Json }) => void
  }

  let { object, shape, known, onEdit }: Props = $props()

  /** The object as it last was of each kind, by the member that says which. */
  const had = new Map<string, Json>()
  const kindOf = (name: string, value: Json | undefined) => JSON.stringify([name, value])

  function edit({ name, value, tells }: Member, next: Json | undefined): void {
    if (tells === true) had.set(kindOf(name, value), object)
    onEdit({ value: withMember(object, name, next, shape, new Date().toISOString(), had.get(kindOf(name, next))) })
  }
</script>

<div class="rows">
  {#each membersOf(object, shape) as member (member.name)}
    <ArgRow name={member.name} field={member.field} value={member.value} {known} onEdit={({ value }) => edit(member, value)} />
  {/each}
</div>

<style>
  .rows { --name: 58px; display: flex; flex-direction: column; gap: 6px; }
</style>
