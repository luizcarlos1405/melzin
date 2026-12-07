// no-outer-styles, in views written here: what it flags, what it leaves alone and what it says.

import { describe, expect, test } from 'bun:test'
import { findings, view } from './rules-helpers.ts'

const MENU = '<nav class="menu"><a href="/" class="item">Home</a></nav>'

const styled = (css: string, markup = MENU, script = '') => `${view(script, markup)}\n<style>\n${css}\n</style>`

/** What the rule finds in a view with these styles. */
async function found(css: string, markup?: string, script?: string) {
  return (await findings(styled(css, markup, script))).filter((each) => each.rule === 'no-outer-styles')
}

describe("flags the view's own elements, styled by what's around the view", () => {
  test.each([
    ':global(.card) .menu {}',
    ':global(.card:hover) .item {}',
    ':global(.card):hover > .menu {}',
    ':global(main) nav.menu {}',
    ':global(#app) .menu {}',
    ':global(.open) .menu {}',
    ':global(.card) > :first-child {}',
    ':global(.dark) :global(.card) .menu {}',
    '.menu, :global(.sidebar.open) .menu {}',
    '@media (hover: hover) { :global(.card) .menu {} }',
    '.menu { :global(.card) & {} }',
  ])('%s', async (css) => expect(await found(css)).toHaveLength(1))

  test.each([
    '<svelte:element this={tag} class="item">Home</svelte:element>',
    '<nav title={tag}>{#if tag}<p><a href="/" class="item">Home</a></p>{/if}</nav>',
  ])('%s', async (markup) => expect(await found(':global(.card) .item {}', markup, 'let { tag }: { tag: string } = $props()')).toHaveLength(1))
})

describe('leaves alone', () => {
  test.each([
    '.menu {}',
    '.menu :global(a) {}',
    '.menu { :global(a) {} }',
    '.menu { &:hover {} }',
    '.global .menu {}',
  ])("the view's own styles: %s", async (css) => expect(await found(css)).toEqual([]))

  test.each([
    ':global(.card) {}',
    ':global(.card .menu) {}',
    ':global(.card) { &:hover {} }',
    ':global(.card) { & + & {} }',
    ':global { .menu {} }',
    ':global { .card .menu {} }',
    '.menu :global { .card .item {} }',
    ':global .card .menu {}',
  ])('styles for the whole page: %s', async (css) => expect(await found(css)).toEqual([]))

  test.each([':root', ':root:has(dialog)', 'html.open', 'body.open', "[dir='rtl']", '.rtl', ':lang(ar)', '.dark', '.darkMode', '.light', "[data-theme='sepia']", "[data-mode='compact']", '.high-contrast'])('what the preview file and the themes set: %s', async (outer) => {
    expect(await found(`:global(${outer}) .menu {}`)).toEqual([])
  })

  test.each([
    ['.menu', MENU, ''],
    ['.menu:not(.closed)', MENU, ''],
    ['nav[data-open].wide', '<nav data-open={open} class:wide={open}><a href="/" class="item">Home</a></nav>', 'let { open }: { open: boolean } = $props()'],
    ['.menu.active', '<nav class={["menu", { active }]}><a href="/" class="item">Home</a></nav>', 'let { active }: { active: boolean } = $props()'],
    ['.size-s', '<nav class={`size-s ${size}`}><a href="/" class="item">Home</a></nav>', 'let { size }: { size: string } = $props()'],
    ['.dragging', '<nav bind:this={nav}><a href="/" class="item">Home</a></nav>', "let nav: HTMLElement\nexport const drag = () => nav.classList.add('dragging')"],
    ['details[open]', '<details><summary class="item">More</summary></details>', ''],
  ])('an element of its own: %s', async (outer, markup, script) => expect(await found(`:global(${outer}) .item {}`, markup, script)).toEqual([]))

  test.each([
    ['a component', '<Trigger>Menu <i class="icon"></i></Trigger>'],
    ['a component that can change', '<svelte:component this={Trigger}><i class="icon"></i></svelte:component>'],
    ['the view in itself', '{#if className}<svelte:self><i class="icon"></i></svelte:self>{/if}'],
    ['a snippet', '{#snippet icon()}<i class="icon"></i>{/snippet}<Trigger {icon} />'],
    ['an element with attributes from elsewhere', '<button type="button" {...trigger}><i class="icon"></i></button>'],
    ['an element with a class from the host', '<div class="menu {className}"><i class="icon"></i></div>'],
    ['an element with an action', '<div use:trigger><i class="icon"></i></div>'],
    ['an element with an attachment', '<div {@attach trigger}><i class="icon"></i></div>'],
    ['a custom element', '<menu-trigger><i class="icon"></i></menu-trigger>'],
  ])("what's inside %s, since that can have any class", async (_, markup) => {
    const css = ":global([data-state='open']) .icon {}"
    const script = "import { Trigger, trigger } from 'some-menus'\nlet { className = '' }: { className?: string } = $props()"
    expect(await found(css, markup, script)).toEqual([])
    expect(await found(css, `${markup}<p><i class="icon"></i></p>`, script)).toHaveLength(1)
  })
})

test.each([
  ['a word it only compares', ':global(.group) .menu {}', '{#if kind === "group"}<nav class="menu">Menu</nav>{/if}', 'let { kind }: { kind: string } = $props()'],
  ["a prop's name", ':global(.group) .menu {}', '<nav class="menu">{group}</nav>', 'let { group }: { group: string } = $props()'],
  ['a word in a comment', ':global(.group) .menu {}', MENU, '// The group is open\nconst open = true'],
])("%s doesn't make the outer element the view's own", async (_, css, markup, script) => expect(await found(css, markup, script)).toHaveLength(1))

test('it says what the view needs around it, and what to do instead', async () => {
  const css = '.menu,\n:global(.sidebar.open):hover\n  .menu { color: red }'
  const [finding] = await found(css)
  expect(finding!.message).toBe(":global(.sidebar.open):hover .menu needs .sidebar.open:hover around the view, so the view looks different where that isn't, as on the canvas. Take a prop for it, and style a class of the view's own.")
  expect(styled(css).slice(finding!.start, finding!.end)).toBe(':global(.sidebar.open):hover\n  .menu')
})
