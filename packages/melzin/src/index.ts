// What a story file or the preview file imports from `melzin`: types, shaped like Storybook's for
// Svelte. They only reach Svelte's and Testing Library's types, so a project's type checker needs
// nothing else, and the module itself is empty, so even a story file that imports it for types
// alone still loads in a frame. melzin.config.ts imports `defineConfig` from `melzin/config`.

export type {
  AnyComponent,
  Args,
  CallbackProps,
  ComponentAnnotations,
  ContextEntries,
  Decorator,
  Limit,
  Limits,
  Meta,
  Now,
  Parameters,
  PlayContext,
  PlayFunction,
  Preview,
  StoryAnnotations,
  StoryContext,
  StoryFunction,
  StoryObj,
  StoryResult,
} from './types.ts'
