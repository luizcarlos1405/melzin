// Text copied for the person to paste, as the reference Ctrl + C makes. Through the Clipboard API,
// which the key pressed lets the page use in a secure context (localhost, or https). Elsewhere, as on
// another machine over plain http (--host), or where the API refuses, as in a frame that isn't allowed
// it, the old way: a field selected for a moment, and copied with execCommand.

/** Copies text; rejects when the browser doesn't let the page. */
export async function copyText(text: string): Promise<void> {
  try {
    // Without the API, this throws before it waits: the old way runs while the key is still pressed
    await navigator.clipboard.writeText(text)
    return
  } catch {
    // No Clipboard API here, or it refused
  }
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.cssText = 'position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0'
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null
  document.body.append(field)
  let copied = false
  try {
    field.focus({ preventScroll: true })
    field.select()
    copied = document.execCommand('copy')
  } finally {
    field.remove()
    focused?.focus({ preventScroll: true })
  }
  if (!copied) throw new Error("the browser doesn't let the page copy")
}
