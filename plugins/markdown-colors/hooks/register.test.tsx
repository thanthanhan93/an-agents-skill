import { expect, test } from 'claude-code/testing'

const input = (
  text: string,
  opts: { surface?: 'terminal' | 'desktop' | 'vscode' | 'mobile'; isFirstOfReply?: boolean; isSummary?: true } = {},
) => ({
  plugin: 'markdown-colors',
  component: 'AssistantMessage',
  surface: opts.surface ?? 'terminal',
  props: {
    text,
    isFirstOfReply: opts.isFirstOfReply ?? true,
    ...(opts.isSummary ? { isSummary: true as const } : {}),
  },
} as const)

test('colors all 6 heading levels and emphasis with the vivid palette', async ($) => {
  const ui = await $.ui.mount(input('# H1\n## H2\n### H3\n#### H4\n##### H5\n###### H6\n**bold** *italic* ***both***'))
  const drawn = await ui.drawn() as { type: string; children: unknown[] }
  expect(drawn.type).toBe('Box')

  const expectedHeadings = [
    ['H1', '#ff6b8b'],
    ['H2', '#ff9a4d'],
    ['H3', '#ffd24d'],
    ['H4', '#9be564'],
    ['H5', '#4dd6f0'],
    ['H6', '#b78bff'],
  ] as const
  for (const [text, color] of expectedHeadings) {
    const el = await ui.find({ type: 'Text', text })
    expect(el?.props).toMatchObject({ color, bold: true })
  }

  const allText = await ui.findAll({ type: 'Text' })
  expect(allText.find(el => el.text === 'bold')?.props).toMatchObject({ color: '#ffbf69', bold: true })
  expect(allText.find(el => el.text === 'italic')?.props).toMatchObject({ color: '#b78bff', italic: true })
  expect(allText.find(el => el.text === 'both')?.props).toMatchObject({ color: '#b78bff', bold: true, italic: true })
  await ui.unmount()
})

test('preserves first-reply bullet on terminal and omits it on continuation', async ($) => {
  const first = await $.ui.mount(input('Hello', { isFirstOfReply: true }))
  expect((await first.find({ type: 'Text', text: /●/ }))?.text).toBe('● ')
  await first.unmount()

  const cont = await $.ui.mount(input('Hello', { isFirstOfReply: false }))
  expect(await cont.find({ type: 'Text', text: /●/ })).toBeUndefined()
  expect((await cont.find({ type: 'Text', text: 'Hello' }))?.text).toBe('Hello')
  await cont.unmount()
})

test('delegates non-terminal surfaces and summaries to native rendering', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })
  for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount(input('# Heading\n**bold**', { surface }))
    expect((await ui.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await ui.unmount()
  }

  const summary = await $.ui.mount(input('**summary**', { isSummary: true }))
  expect((await summary.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
  await summary.unmount()
})

test('handles whitespace-flanked asterisks and cross-marker nesting', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  const math = await $.ui.mount(input('2 * 3 * 4'))
  expect((await math.find({ type: 'Text', text: '2 * 3 * 4' }))?.text).toBe('2 * 3 * 4')
  await math.unmount()

  const cross = await $.ui.mount(input('*outer _inner_ outer*'))
  const crossSpans = await cross.findAll({ type: 'Text' })
  expect(crossSpans.find(el => el.text === 'inner')?.props).toMatchObject({ color: '#b78bff', italic: true })
  expect(crossSpans.find(el => el.text === 'outer ')?.props).toMatchObject({ color: '#b78bff', italic: true })
  await cross.unmount()

  const boldItalic = await $.ui.mount(input('**bold _italic_**'))
  const biSpans = await boldItalic.findAll({ type: 'Text' })
  expect(biSpans.find(el => el.text === 'bold ')?.props).toMatchObject({ color: '#ffbf69', bold: true })
  expect(biSpans.find(el => el.text === 'italic')?.props).toMatchObject({ color: '#b78bff', bold: true, italic: true })
  await boldItalic.unmount()

  const overlapped = await $.ui.mount(input('*a _b* c_'))
  expect((await overlapped.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
  await overlapped.unmount()
})

test('preserves blank-line spacing as a non-empty row', async ($) => {
  const ui = await $.ui.mount(input('# Heading\n\nParagraph', { isFirstOfReply: false }))
  const drawn = await ui.drawn() as { type: string; children: Array<{ children?: unknown[] }> }
  expect(drawn.type).toBe('Box')
  expect(drawn.children).toHaveLength(3)
  expect(drawn.children[1]?.children).toEqual([' '])
  await ui.unmount()
})

test('streamed incomplete markup delegates until complete', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })
  const partial = await $.ui.mount(input('**unfinished'))
  expect((await partial.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
  await partial.unmount()
  const complete = await $.ui.mount(input('**finished**'))
  expect((await complete.find({ type: 'Text', text: /finished/ }))?.text).toBe('finished')
  await complete.unmount()
})

test('renders mixed messages with colored headings/emphasis and native Markdown blocks', async ($) => {
  const mixed = [
    '# Summary',
    '',
    'Here is **bold** and *italic*.',
    '',
    '- item one',
    '- item two with `code`',
    '',
    '```ts',
    'const x = 1',
    '```',
    '',
    '| A | B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    'See [docs](https://example.com).',
  ].join('\n')

  const ui = await $.ui.mount(input(mixed))
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts.find(el => el.text === 'Summary')?.props).toMatchObject({ color: '#ff6b8b', bold: true })
  expect(texts.find(el => el.text === 'bold')?.props).toMatchObject({ color: '#ffbf69', bold: true })
  expect(texts.find(el => el.text === 'italic')?.props).toMatchObject({ color: '#b78bff', italic: true })

  const md = await ui.find({ type: 'Markdown' })
  expect(md?.text).toContain('- item one')
  expect(md?.text).toContain('```ts')
  expect(md?.text).toContain('| A | B |')
  expect(md?.text).toContain('[docs](https://example.com)')
  await ui.unmount()
})

test('preserves cross-block link definitions and footnotes via full delegation', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })
  for (const text of [
    '# Heading\n\nSee [ref][1].\n\n[1]: https://example.com',
    '# Heading\n\nNote[^a].\n\n[^a]: footnote',
  ]) {
    const ui = await $.ui.mount(input(text))
    expect((await ui.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await ui.unmount()
  }
})

test('streaming unclosed fence in mixed message keeps heading colored and fence in Markdown', async ($) => {
  const ui = await $.ui.mount(input('# Title\n\n```ts\nconst x = 1'))
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts.find(el => el.text === 'Title')?.props).toMatchObject({ color: '#ff6b8b', bold: true })
  const md = await ui.find({ type: 'Markdown' })
  expect(md?.text).toBe('```ts\nconst x = 1')
  await ui.unmount()
})

test('preserves multiline emphasis and wrapped paragraphs as units', async ($) => {
  const text = [
    '**bold',
    'across lines**',
    '',
    'Wrapped line one',
    'wrapped line two with [link](https://example.com)',
  ].join('\n')

  const ui = await $.ui.mount(input(text))
  const texts = await ui.findAll({ type: 'Text' })
  const span = texts.find(el => el.text === 'bold\nacross lines' && el.props.color !== undefined)
  expect(span?.props).toMatchObject({ color: '#ffbf69', bold: true })
  const md = await ui.find({ type: 'Markdown' })
  expect(md?.text).toBe('Wrapped line one\nwrapped line two with [link](https://example.com)')
  await ui.unmount()
})

test('colors inline code mint and paths in backticks blue with clickable absolute file links', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  const ui = await $.ui.mount(input([
    'Code `const x = 1`, `e.props`, `/exit`, `a/b`, `arr[0]`, `//server/share/file.txt`.',
    'Paths `/Users/than.an/file.ts:16`, `/tmp/a#b.ts`, `/etc/hosts`, `./hooks/register.tsx`, `../README.md`, `~/.claude/settings.json`, `src/index.ts`, `plugins/markdown-colors/`.',
  ].join('\n')))

  const texts = await ui.findAll({ type: 'Text' })
  for (const codeText of ['const x = 1', 'e.props', '/exit', 'a/b', 'arr[0]', '//server/share/file.txt']) {
    expect(texts.find(el => el.text === codeText && el.props.color !== undefined)?.props).toMatchObject({ color: '#5eead4' })
  }
  for (const pathText of [
    '/Users/than.an/file.ts:16',
    '/tmp/a#b.ts',
    '/etc/hosts',
    './hooks/register.tsx',
    '../README.md',
    '~/.claude/settings.json',
    'src/index.ts',
    'plugins/markdown-colors/',
  ]) {
    expect(texts.find(el => el.text === pathText && el.props.color !== undefined)?.props).toMatchObject({ color: '#7c9cff' })
  }

  const links = await ui.findAll({ type: 'Link' })
  expect(links.map(l => l.props.href)).toEqual(['file:///Users/than.an/file.ts', 'file:///tmp/a%23b.ts', 'file:///etc/hosts'])
  await ui.unmount()

  const unclosed = await $.ui.mount(input('`unfinished'))
  expect((await unclosed.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
  await unclosed.unmount()
})

test('handles fenced code inside lists and blockquotes adjacent to headings or fences', async ($) => {
  const listWithFence = [
    '- item',
    '  ```ts',
    '  const x = 1',
    '  ```',
    '',
    '# After list',
  ].join('\n')
  const ui1 = await $.ui.mount(input(listWithFence))
  expect((await ui1.find({ type: 'Markdown' }))?.text).toContain('```ts\n  const x = 1\n  ```')
  const texts1 = await ui1.findAll({ type: 'Text' })
  expect(texts1.find(el => el.text === 'After list')?.props).toMatchObject({ color: '#ff6b8b', bold: true })
  await ui1.unmount()

  const quoteAdj = [
    '> quote',
    '# Adjacent heading',
    '> quote 2',
    '```js',
    'x',
    '```',
  ].join('\n')
  const ui2 = await $.ui.mount(input(quoteAdj))
  const texts2 = await ui2.findAll({ type: 'Text' })
  expect(texts2.find(el => el.text === 'Adjacent heading')?.props).toMatchObject({ color: '#ff6b8b', bold: true })
  const mds2 = await ui2.findAll({ type: 'Markdown' })
  expect(mds2.map(m => m.text)).toEqual(['> quote', '> quote 2\n```js\nx\n```'])
  await ui2.unmount()

  const spacedThematic = [
    '# Before',
    '- - -',
    'Paragraph after break',
    '* * *',
    '# After',
  ].join('\n')
  const ui3 = await $.ui.mount(input(spacedThematic))
  const texts3 = await ui3.findAll({ type: 'Text' })
  expect(texts3.find(el => el.text === 'Before')?.props).toMatchObject({ color: '#ff6b8b', bold: true })
  expect(texts3.find(el => el.text === 'Paragraph after break')?.text).toBe('Paragraph after break')
  expect(texts3.find(el => el.text === 'After')?.props).toMatchObject({ color: '#ff6b8b', bold: true })
  const mds3 = await ui3.findAll({ type: 'Markdown' })
  expect(mds3.map(m => m.text)).toEqual(['- - -', '* * *'])
  await ui3.unmount()
})

test('keeps multiline HTML comments and blocks intact across blank lines', async ($) => {
  const html = [
    '<!--',
    '',
    '# Not a heading',
    '',
    '-->',
    '',
    '<details>',
    '',
    '# Inside details',
    '',
    '</details>',
    '',
    '# Real heading',
  ].join('\n')
  const ui = await $.ui.mount(input(html))
  const md = await ui.find({ type: 'Markdown' })
  expect(md?.text).toContain('# Not a heading')
  expect(md?.text).toContain('# Inside details')
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts.find(el => el.text === 'Real heading')?.props).toMatchObject({ color: '#ff6b8b', bold: true })
  expect(texts.find(el => el.text === 'Not a heading')).toBeUndefined()
  expect(texts.find(el => el.text === 'Inside details')).toBeUndefined()
  await ui.unmount()
})

test('unsupported constructs delegate to native rendering', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })
  const unsupported = [
    '- item',
    '* item',
    '+ item',
    '1. item',
    '> quote',
    '    indented code',
    '\ttabbed code',
    'Heading\n==',
    'Heading\n--',
    'Heading\n---',
    'a | b\n---|---\nc | d',
    '[link](https://example.com)',
    '```js\n**code**\n```',
  ]
  for (const text of unsupported) {
    const ui = await $.ui.mount(input(text))
    expect((await ui.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await ui.unmount()
  }
})
