<!-- Content that goes past its box on purpose, which the check leaves alone: a count on a bell, an
     open dropdown, a tooltip, a carousel whose viewport hides its other slides, chips in a row that
     scrolls sideways, and a status line a negative margin tucks under its title. -->
<script lang="ts">
  let { pattern }: { pattern: 'badge' | 'dropdown' | 'tooltip' | 'carousel' | 'chips' | 'tucked' } = $props()

  const chips = ['Pizza', 'Tacos', 'Sushi', 'Pasta', 'Salad', 'Curry', 'Ramen', 'Burgers']
</script>

<div class="page">
  {#if pattern === 'badge'}
    <!-- The count sits on the bell's corner, half outside it -->
    <button class="bell" type="button">
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /></svg>
      <span class="badge">12</span>
    </button>
  {:else if pattern === 'dropdown'}
    <!-- The menu opens below its button, out of the dropdown's box -->
    <div class="dropdown">
      <button class="toggle" type="button" aria-expanded="true">Sort by</button>
      <ul class="menu">
        <li>Newest first</li>
        <li>Oldest first</li>
        <li>Most votes</li>
      </ul>
    </div>
  {:else if pattern === 'tooltip'}
    <!-- The tip shows above its field, out of the field's box -->
    <div class="field">
      <label for="name">Name</label>
      <input id="name" value="Ana Souza" />
      <p class="tip" role="tooltip">As it is on your ID</p>
    </div>
  {:else if pattern === 'carousel'}
    <!-- One slide shows; the others are to its right, hidden by the viewport -->
    <div class="viewport">
      <div class="track">
        <p class="slide">Pizza</p>
        <p class="slide">Tacos</p>
        <p class="slide">Sushi</p>
      </div>
    </div>
  {:else if pattern === 'tucked'}
    <!-- The status line goes 8 px up past the top of its column, into the space under the title -->
    <h2 class="heading">Checkout</h2>
    <div class="steps">
      <p class="status">Loading checkout…</p>
      <button type="button">Pay</button>
    </div>
  {:else}
    <!-- At mobile, the chips go on past the row, and the scroller scrolls to them -->
    <div class="scroller">
      <div class="row">
        {#each chips as chip (chip)}
          <span class="chip">{chip}</span>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .page {
    padding: 48px 24px 24px;
  }

  .bell {
    position: relative;
    width: 40px;
    height: 40px;
    padding: 8px;
    border: 0;
    background: var(--card);
    color: var(--ink);
  }
  .badge {
    position: absolute;
    top: -10px;
    right: -10px;
    min-width: 20px;
    height: 20px;
    border-radius: 10px;
    background: #b00020;
    color: #ffffff;
    font-size: 12px;
    line-height: 20px;
    text-align: center;
  }

  .dropdown {
    position: relative;
    display: inline-block;
  }
  .toggle {
    height: 32px;
  }
  .menu {
    position: absolute;
    top: 100%;
    left: 0;
    width: 160px;
    margin: 4px 0 0;
    padding: 4px 0;
    list-style: none;
    background: var(--card);
  }
  .menu li {
    padding: 4px 12px;
  }

  .field {
    position: relative;
    display: grid;
    gap: 4px;
    width: 200px;
  }
  .tip {
    position: absolute;
    bottom: 100%;
    left: 0;
    margin: 0 0 8px;
    padding: 2px 8px;
    background: var(--ink);
    color: var(--paper);
    font-size: 12px;
    line-height: 16px;
    white-space: nowrap;
  }

  .viewport {
    overflow: hidden;
  }
  .track {
    display: flex;
  }
  .slide {
    flex: 0 0 100%;
    height: 120px;
    margin: 0;
    padding: 16px;
    box-sizing: border-box;
    background: var(--card);
  }

  .heading {
    margin: 0 0 12px;
    font-size: 20px;
    line-height: 28px;
  }
  .steps {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .status {
    margin: -8px 0 0;
    font-size: 13px;
    line-height: 16px;
  }

  .scroller {
    overflow-x: auto;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  .chip {
    flex: none;
    width: 80px;
    padding: 4px 0;
    border-radius: 16px;
    background: var(--card);
    text-align: center;
  }
</style>
