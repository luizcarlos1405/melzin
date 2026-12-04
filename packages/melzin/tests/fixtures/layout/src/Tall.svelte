<!-- A page taller than a phone's screen, in a fullscreen story: it goes on below the frame, down to
     the icon at its end, at 1200 px. -->
<main class="tall">
  <h1 class="top">Top</h1>
  <footer class="end">
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /></svg>
    The end
  </footer>
</main>

<style>
  .tall {
    position: relative;
    height: 1200px;
  }
  .top {
    margin: 0;
  }
  .end {
    position: absolute;
    bottom: 0;
    display: flex;
    gap: 8px;
    height: 24px;
  }
</style>
