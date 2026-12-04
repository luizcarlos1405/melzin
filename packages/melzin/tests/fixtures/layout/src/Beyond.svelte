<!-- A row wider than a phone: cut at mobile's right edge, and fine at desktop. -->
<div class="row">
  <span class="chip">Pizza</span>
  <span class="chip">Tacos</span>
  <span class="chip">Sushi</span>
</div>

<style>
  .row {
    display: flex;
    gap: 8px;
    width: 480px;
    padding: 16px;
    box-sizing: border-box;
  }
  .chip {
    flex: 1;
  }
</style>
