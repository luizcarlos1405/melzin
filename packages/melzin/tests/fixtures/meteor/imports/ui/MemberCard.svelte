<script lang="ts">
  import { initials } from '/imports/ui/initials.js'

  interface Props {
    member: { handle: string; name: string }
    following?: boolean
    onfollow: (event: { handle: string }) => void
  }
  let { member, following = false, onfollow }: Props = $props()
</script>

<article class="member">
  <img src="/avatar.svg" alt="" width="48" height="48" />
  <span class="initials">{initials(member.name)}</span>
  <h3>{member.name}</h3>
  <button class={['follow', { following }]} onclick={() => onfollow({ handle: member.handle })}>
    {following ? 'Following' : 'Follow'}
  </button>
</article>

<style>
  .member {
    background: var(--card);
    color: var(--accent);
  }
</style>
