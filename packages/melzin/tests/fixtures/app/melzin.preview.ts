// What every story gets: the app's global styles, a frame around it, and a Svelte context.
import type { Preview } from 'melzin'
import PreviewFrame from './src/PreviewFrame.svelte'
import './src/app.css'

export default {
  args: { tone: 'warm' },
  parameters: { backgrounds: { default: 'paper' }, layout: 'fullscreen' },
  decorators: [() => ({ Component: PreviewFrame, props: { label: 'preview' } })],
  context: ({ parameters }) => new Map([['greeting', parameters.greeting ?? 'Hello from the preview']]),
} satisfies Preview
