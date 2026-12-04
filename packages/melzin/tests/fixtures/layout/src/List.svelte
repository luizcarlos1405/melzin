<!-- A list whose boxes are known, whatever the font: at mobile, the page is 390 × 272, and each option
     is 358 × 56, from 16,72 down, 8 px apart. -->
<script lang="ts">
  let { options }: { options: { initial: string; label: string }[] } = $props()
</script>

<main class="page">
  <h1 class="title">Lunch</h1>
  <ul class="options">
    {#each options as option (option.label)}
      <li class="option">
        <span class="initial">{option.initial}</span>
        <span class="name">{option.label}</span>
        <button class="vote" type="button">Vote</button>
      </li>
    {/each}
  </ul>
</main>

<style>
  .page {
    padding: 16px;
  }
  .title {
    margin: 0;
    height: 40px;
    font-size: 24px;
    line-height: 40px;
  }
  .options {
    display: grid;
    gap: 8px;
    margin: 16px 0 0;
    padding: 0;
    list-style: none;
  }
  .option {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 56px;
    padding: 0 12px;
    box-sizing: border-box;
    border-radius: 8px;
    background: var(--card);
  }
  .initial {
    width: 32px;
    height: 32px;
    line-height: 32px;
    text-align: center;
  }
  .name {
    flex: 1;
  }
  .vote {
    width: 64px;
    height: 32px;
  }
</style>
