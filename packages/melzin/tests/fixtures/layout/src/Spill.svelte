<!-- Text too big for its box: a word that spills out of a tile, and a label that cuts its text off.
     The rest is meant: an ellipsis, a clamp, and a box that scrolls. -->
<div class="stack">
  <div class="tile">Supercalifragilisticexpialidocious</div>
  <p class="label">Pepperoni with extra cheese</p>
  <p class="ellipsis">Pepperoni with extra cheese</p>
  <p class="clamped">Pepperoni with extra cheese and mushrooms, olives, onions and peppers</p>
  <div class="scroller"><p>One</p><p>Two</p><p>Three</p><p>Four</p></div>
</div>

<style>
  .stack {
    display: grid;
    gap: 16px;
    justify-items: start;
    padding: 16px;
  }
  .tile {
    width: 80px;
  }
  p {
    margin: 0;
  }
  .label,
  .ellipsis {
    width: 100px;
    overflow: hidden;
    white-space: nowrap;
  }
  .ellipsis {
    text-overflow: ellipsis;
  }
  .clamped {
    width: 120px;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .scroller {
    width: 80px;
    height: 48px;
    overflow: auto;
  }
</style>
