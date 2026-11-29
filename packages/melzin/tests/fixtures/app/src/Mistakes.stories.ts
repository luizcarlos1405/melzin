// Story files that Melzin can't render, each for its own reason.
import Label from './Label.svelte'

export default { component: Label, args: { text: 'Hi' }, excludeStories: ['sampleText'] }

export const sampleText = 'not a story'
export function Csf2() {
  return { Component: Label }
}
export const WithRender = { render: () => ({ Component: Label }) }
export const SilentDecorator = { decorators: [() => undefined] }
export const NotAnObject = 42
