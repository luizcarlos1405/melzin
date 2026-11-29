<script lang="ts">
  // What a view shouldn't do, and Melzin makes deterministic anyway: read the clock and randomness.
  const started = new Date()
  const values = {
    iso: started.toISOString(),
    now: Date.now(),
    called: typeof Date(),
    parsed: new Date('2020-02-02T00:00:00Z').toISOString(),
    random: Math.random(),
    uuid: crypto.randomUUID(),
    bytes: Array.from(crypto.getRandomValues(new Uint8Array(4))).join(','),
    isDate: started instanceof Date,
  }
</script>

<pre class="clock">{JSON.stringify(values)}</pre>
