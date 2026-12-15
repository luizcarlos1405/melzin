<!--
  The shortcuts, which ? shows above the toolbar's right end. A static design: it takes no props, so
  Melzin shows it as it's written (decision 16), and the canvas's page (Canvas.svelte) has it while
  it shows.
-->
<section class="help" id="help" aria-label="Shortcuts">
  <h2>Shortcuts</h2>
  <dl>
    <div><dt>Click</dt><dd>Select a design; in the one selected, pick an element</dd></div>
    <div><dt>Drag, <kbd>Space</kbd> + drag</dt><dd>Move around</dd></div>
    <div><dt>Scroll (<kbd>Shift</kbd>: sideways)</dt><dd>Move around</dd></div>
    <div><dt><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + scroll, pinch</dt><dd>Zoom</dd></div>
    <div><dt><kbd>+</kbd> <kbd>−</kbd></dt><dd>Zoom in, out</dd></div>
    <div><dt><kbd>Shift</kbd> + <kbd>0</kbd></dt><dd>Actual size</dd></div>
    <div><dt><kbd>Shift</kbd> + <kbd>1</kbd></dt><dd>Fit everything</dd></div>
    <div><dt><kbd>Shift</kbd> + <kbd>2</kbd>, double-click</dt><dd>Fit the design</dd></div>
    <div><dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Previous, next design</dd></div>
    <div><dt><kbd>↑</kbd> <kbd>↓</kbd></dt><dd>The design above, below</dd></div>
    <div><dt><kbd>U</kbd></dt><dd>Use the design: clicks and keys go to its page</dd></div>
    <div><dt><kbd>Enter</kbd></dt><dd>Open the design on its own, beside its panel</dd></div>
    <div><dt><kbd>C</kbd> <kbd>S</kbd></dt><dd>Copy, save the design as an image</dd></div>
    <div><dt><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>C</kbd></dt><dd>Copy a reference to the element or design, for an AI agent</dd></div>
    <div><dt><kbd>/</kbd></dt><dd>Search</dd></div>
    <div><dt><kbd>R</kbd></dt><dd>Reload the designs</dd></div>
    <div><dt><kbd>\</kbd></dt><dd>Show or hide the list</dd></div>
    <div><dt><kbd>P</kbd></dt><dd>Show or hide the panel: the design's args and events</dd></div>
    <div><dt><kbd>Esc</kbd></dt><dd>Stop using the design, drop the element picked, deselect, then clear the search</dd></div>
  </dl>
</section>
