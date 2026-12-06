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

  const mds = await ui.findAll({ type: 'Markdown' })
  const mdText = mds.map(m => m.text).join('\n\n')
  expect(texts.find(el => el.text === '- ')?.text).toBe('- ')
  expect(texts.find(el => el.text === 'item one')?.text).toBe('item one')
  expect(texts.find(el => el.text === 'code' && el.props.color !== undefined)?.props).toMatchObject({ color: '#5eead4' })
  expect(mdText).toContain('```ts')
  expect(mdText).toContain('[docs](https://example.com)')
  expect(texts.find(el => el.text === 'A' && el.props.color !== undefined)?.props).toMatchObject({ color: '#4dd6f0', bold: true })
  expect(texts.find(el => el.text === 'B' && el.props.color !== undefined)?.props).toMatchObject({ color: '#4dd6f0', bold: true })
  await ui.unmount()
})

test('colors Markdown table headers cyan while preserving alignment, content, and links', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  const table = [
    '| Name | Align | Link |',
    '| :--- | :---: | ---: |',
    '| `foo` | **mid** | right |',
    '| `bar` | x | [docs](https://example.com) |',
  ].join('\n')

  const ui = await $.ui.mount(input(table))
  const texts = await ui.findAll({ type: 'Text' })
  for (const hdr of ['Name', 'Align', 'Link']) {
    expect(texts.find(el => el.text === hdr && el.props.color !== undefined)?.props).toMatchObject({ color: '#4dd6f0', bold: true })
  }
  expect(texts.find(el => el.text === 'foo' && el.props.color !== undefined)?.props).toMatchObject({ color: '#5eead4' })
  expect(texts.find(el => el.text === 'mid' && el.props.color !== undefined)?.props).toMatchObject({ color: '#ffbf69', bold: true })
  expect(texts.find(el => el.text === 'docs' && el.props.color !== undefined)?.props).toMatchObject({ color: '#7c9cff', underline: true })
  expect((await ui.findAll({ type: 'Link' })).map(l => l.props.href)).toEqual(['https://example.com'])

  // Box-drawing rows without Link nodes should have identical character width.
  const rows = texts.filter(el => el.text.startsWith('┌') || el.text.startsWith('├') || el.text.startsWith('└') || (el.text.startsWith('│ ') && el.text.endsWith('│') && !el.text.includes('bar')))
  expect(rows).toHaveLength(5)
  const widths = new Set(rows.map(r => r.text.length))
  expect(widths.size).toBe(1)
  await ui.unmount()

  // Tables with unsupported cell HTML delegate to native rendering.
  const htmlTable = await $.ui.mount(input('a | b\n---|---\n<br> | d'))
  expect((await htmlTable.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
  await htmlTable.unmount()
})

test('table handles Vietnamese NFC/NFD, CJK widths, first-reply 2-column prefix overflow, extra cells, escaped pipes, formatted links, and block boundaries', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  for (const fallbackTable of [
    '| Col | Val |\n| --- | --- |\n| 🚀 | ok |',
    '| A | B |\n| --- | --- |\n| 1 | 2 | 3 |',
    '| A |\n| --- |\n| [unc](file://server/share/file.txt) |',
    '| A |\n| --- |\n| `a\\|b` |',
  ]) {
    const ui = await $.ui.mount(input(fallbackTable))
    expect((await ui.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await ui.unmount()
  }

  // Vietnamese NFC and NFD combining marks + CJK wide characters render with cyan headers and accurate padding.
  const unicodeTable = [
    '| Tên | Ngôn |',
    '| --- | --- |',
    '| Tiếng | 中文 |',
    '| e\u0301 | ok |',
  ].join('\n')
  const uni = await $.ui.mount(input(unicodeTable))
  const uniTexts = await uni.findAll({ type: 'Text' })
  expect(uniTexts.find(el => el.text === 'Tên' && el.props.color !== undefined)?.props).toMatchObject({ color: '#4dd6f0', bold: true })
  expect(uniTexts.find(el => el.text === 'Ngôn' && el.props.color !== undefined)?.props).toMatchObject({ color: '#4dd6f0', bold: true })
  // 'Tiếng' is 5 cols, 'Ngôn' is 4 cols, '中文' is 4 cols -> top border: ┌───────┬──────┐
  expect(uniTexts.find(el => el.text.startsWith('┌'))?.text).toBe('┌───────┬──────┐')
  await uni.unmount()

  // First-reply '● ' prefix consumes 2 columns: 14-wide table fits in 15 cols only when isFirstOfReply is false.
  const exactTable = '| Name | Val |\n| --- | --- |\n| abcd | xyz |' // totalWidth = 14
  const fitsCont = await $.ui.mount({
    plugin: 'markdown-colors',
    component: 'AssistantMessage',
    surface: 'terminal',
    viewport: { columns: 15, rows: 24 },
    props: { text: exactTable, isFirstOfReply: false },
  })
  expect((await fitsCont.findAll({ type: 'Text' })).find(el => el.text === 'Name' && el.props.color !== undefined)?.props).toMatchObject({ color: '#4dd6f0', bold: true })
  await fitsCont.unmount()

  const overflowsFirst = await $.ui.mount({
    plugin: 'markdown-colors',
    component: 'AssistantMessage',
    surface: 'terminal',
    viewport: { columns: 15, rows: 24 },
    props: { text: exactTable, isFirstOfReply: true },
  })
  expect((await overflowsFirst.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
  await overflowsFirst.unmount()

  // Escaped pipes, formatted link labels, and adjacent heading with pipe.
  const complex = [
    '| Key | Link |',
    '| --- | --- |',
    '| a \\| b | [**docs**](https://example.com) |',
    '# Heading | pipe',
  ].join('\n')
  const ui = await $.ui.mount(input(complex))
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts.find(el => el.text === 'a | b')?.text).toBe('a | b')
  expect(texts.find(el => el.text === 'docs' && el.props.bold)?.props).toMatchObject({ color: '#7c9cff', bold: true, underline: true })
  expect(texts.find(el => el.text === 'Heading | pipe')).toBeUndefined()
  expect((await ui.find({ type: 'Markdown' }))?.text).toBe('# Heading | pipe')
  await ui.unmount()
})

test('preserves nested parentheses in table cell link URLs and delegates unbalanced URLs', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  const wikiTable = [
    '| Topic | Link |',
    '| --- | --- |',
    '| Wiki | [x](https://en.wikipedia.org/wiki/Foo_(bar)) |',
    '| Deep | [nested](https://example.com/a_(b_(c))) (ok) |',
  ].join('\n')

  const ui = await $.ui.mount(input(wikiTable))
  const links = await ui.findAll({ type: 'Link' })
  expect(links.map(l => l.props.href)).toEqual([
    'https://en.wikipedia.org/wiki/Foo_(bar)',
    'https://example.com/a_(b_(c))',
  ])
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts.find(el => el.text === 'x' && el.props.color !== undefined)?.props).toMatchObject({ color: '#7c9cff', underline: true })
  expect(texts.find(el => el.text === ')')).toBeUndefined()
  expect(texts.find(el => el.text === ' (ok)')?.text).toBe(' (ok)')
  await ui.unmount()

  const unbalanced = '| A |\n| --- |\n| [broken](https://example.com/foo_(bar) |'
  const fallback = await $.ui.mount(input(unbalanced))
  expect((await fallback.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
  await fallback.unmount()
})

test('splits unescaped pipes inside backticks per GFM instead of merging table cells', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  for (const pipeInTicks of [
    '| A | B |\n| --- | --- |\n| `a | b` |',
    '| A | B |\n| --- | --- |\n| `a | b` | c |',
    '| `a | b` |\n| --- |\n| 1 |',
  ]) {
    const ui = await $.ui.mount(input(pipeInTicks))
    expect((await ui.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await ui.unmount()
  }
})

test('does not parse setext headings with escaped or backticked pipes as tables while keeping single-column GFM tables', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  for (const setext of [
    'Foo \\| Bar\n---',
    'Use `a | b`\n---',
    'Use `a \\| b`\n---',
  ]) {
    const ui = await $.ui.mount(input(setext))
    expect((await ui.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await ui.unmount()
  }

  const mixed = '# Title\n\nFoo \\| Bar\n---'
  const mixedUi = await $.ui.mount(input(mixed))
  expect((await mixedUi.find({ type: 'Markdown' }))?.text).toBe('Foo \\| Bar\n---')
  expect((await mixedUi.findAll({ type: 'Text' })).find(el => el.text.startsWith('┌'))).toBeUndefined()
  await mixedUi.unmount()

  for (const singleCol of [
    '| Col |\n| --- |\n| val |',
    '| Col\n| ---\n| val',
    'Col |\n--- |\nval |',
  ]) {
    const ui = await $.ui.mount(input(singleCol))
    const texts = await ui.findAll({ type: 'Text' })
    expect(texts.find(el => el.text === 'Col' && el.props.color !== undefined)?.props).toMatchObject({ color: '#4dd6f0', bold: true })
    await ui.unmount()
  }
})

test('omits middle border on header-only tables', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  const ui = await $.ui.mount(input('| Name | Value |\n| --- | --- |'))
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts.find(el => el.text === 'Name' && el.props.color !== undefined)?.props).toMatchObject({ color: '#4dd6f0', bold: true })
  expect(texts.find(el => el.text === 'Value' && el.props.color !== undefined)?.props).toMatchObject({ color: '#4dd6f0', bold: true })
  expect(texts.find(el => el.text.startsWith('┌'))?.text).toBe('┌──────┬───────┐')
  expect(texts.find(el => el.text.startsWith('├'))).toBeUndefined()
  expect(texts.find(el => el.text.startsWith('└'))?.text).toBe('└──────┴───────┘')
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
  expect(texts2.some(el => el.text === '> ')).toBe(true)
  expect(texts2.find(el => el.text === 'quote')?.text).toBe('quote')
  expect(texts2.find(el => el.text === 'quote 2')?.text).toBe('quote 2')
  const mds2 = await ui2.findAll({ type: 'Markdown' })
  expect(mds2.map(m => m.text)).toEqual(['```js\nx\n```'])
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

test('colors bold and italic text in ordered and unordered lists while preserving list formatting', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  const listMsg = [
    '- **bold dash** and *italic dash*',
    '* ***both star***',
    '+ plain plus with `code`',
    '1. **first** ordered',
    '2) *second* ordered',
    '  - **nested** child',
    '    10. _deep_ child',
    '',
    '- **multiline',
    '  bold** item',
  ].join('\n')

  const ui = await $.ui.mount(input(listMsg, { isFirstOfReply: false }))
  const texts = await ui.findAll({ type: 'Text' })

  for (const marker of ['- ', '* ', '+ ', '1. ', '2) ', '  - ', '    10. ']) {
    expect(texts.some(el => el.text === marker)).toBe(true)
  }
  expect(texts.find(el => el.text === 'bold dash')?.props).toMatchObject({ color: '#ffe0b2', bold: true })
  expect(texts.find(el => el.text === 'italic dash')?.props).toMatchObject({ color: '#d8c2ff', italic: true })
  expect(texts.find(el => el.text === 'both star')?.props).toMatchObject({ color: '#d8c2ff', bold: true, italic: true })
  expect(texts.find(el => el.text === 'code' && el.props.color !== undefined)?.props).toMatchObject({ color: '#5eead4' })
  expect(texts.find(el => el.text === 'first')?.props).toMatchObject({ color: '#ffe0b2', bold: true })
  expect(texts.find(el => el.text === 'second')?.props).toMatchObject({ color: '#d8c2ff', italic: true })
  expect(texts.find(el => el.text === 'nested')?.props).toMatchObject({ color: '#ffe0b2', bold: true })
  expect(texts.find(el => el.text === 'deep')?.props).toMatchObject({ color: '#d8c2ff', italic: true })
  expect(texts.find(el => el.text === 'multiline\n  bold')?.props).toMatchObject({ color: '#ffe0b2', bold: true })
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  await ui.unmount()

  // Lists with unsupported constructs (links, invalid task markers, unbalanced emphasis) delegate as a whole block.
  for (const fallbackList of [
    '1. **bold**\n2. [link](https://example.com)',
    '- [foo] todo with **bold**',
    '- [x]no-space',
    '- **unfinished',
  ]) {
    const fb = await $.ui.mount(input(fallbackList))
    expect((await fb.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await fb.unmount()
  }
})

test('colors standalone strikethrough and delegates unsafe tilde syntax', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  const ui = await $.ui.mount(input('~~strike~~ and ~~**bold strike**~~ and ~~*italic strike*~~', { isFirstOfReply: false }))
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts.find(el => el.text === 'strike')?.props).toMatchObject({ color: '#94a3b8', strikethrough: true })
  expect(texts.find(el => el.text === 'bold strike')?.props).toMatchObject({ color: '#ffbf69', bold: true, strikethrough: true })
  expect(texts.find(el => el.text === 'italic strike')?.props).toMatchObject({ color: '#b78bff', italic: true, strikethrough: true })
  await ui.unmount()

  for (const fallback of [
    '~~unclosed',
    '~single~',
    '~~~triple~~~',
    '~~a *b~~ c*',
  ]) {
    const fb = await $.ui.mount(input(fallback))
    expect((await fb.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await fb.unmount()
  }
})

test('colors strikethrough in ordered and unordered lists', async ($) => {
  const listMsg = [
    '- ~~deleted dash~~ and **bold**',
    '1. ~~deleted ordered~~ and *italic*',
  ].join('\n')

  const ui = await $.ui.mount(input(listMsg, { isFirstOfReply: false }))
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts.some(el => el.text === '- ')).toBe(true)
  expect(texts.some(el => el.text === '1. ')).toBe(true)
  expect(texts.find(el => el.text === 'deleted dash')?.props).toMatchObject({ color: '#cbd5e1', strikethrough: true })
  expect(texts.find(el => el.text === 'bold')?.props).toMatchObject({ color: '#ffe0b2', bold: true })
  expect(texts.find(el => el.text === 'deleted ordered')?.props).toMatchObject({ color: '#cbd5e1', strikethrough: true })
  expect(texts.find(el => el.text === 'italic')?.props).toMatchObject({ color: '#d8c2ff', italic: true })
  await ui.unmount()
})

test('colors task list checkboxes green/red and emphasis/strikethrough while preserving layout', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  const tasks = [
    '- [ ] **unchecked bold** item',
    '- [x] *checked italic* item',
    '1. [X] ~~checked strike~~ item',
    '  * [ ] `code` task',
  ].join('\n')

  const ui = await $.ui.mount(input(tasks, { isFirstOfReply: false }))
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts.some(el => el.text === '- ')).toBe(true)
  expect(texts.some(el => el.text === '1. ')).toBe(true)
  expect(texts.some(el => el.text === '  * ')).toBe(true)

  const uncheckedBoxes = texts.filter(el => el.text === '[ ]')
  expect(uncheckedBoxes).toHaveLength(2)
  for (const box of uncheckedBoxes) {
    expect(box.props).toMatchObject({ color: '#ff6b8b' })
  }
  expect(texts.find(el => el.text === '[x]')?.props).toMatchObject({ color: '#9be564' })
  expect(texts.find(el => el.text === '[X]')?.props).toMatchObject({ color: '#9be564' })

  expect(texts.find(el => el.text === 'unchecked bold')?.props).toMatchObject({ color: '#ffe0b2', bold: true })
  expect(texts.find(el => el.text === 'checked italic')?.props).toMatchObject({ color: '#d8c2ff', italic: true })
  expect(texts.find(el => el.text === 'checked strike')?.props).toMatchObject({ color: '#cbd5e1', strikethrough: true })
  expect(texts.find(el => el.text === 'code' && el.props.color !== undefined)?.props).toMatchObject({ color: '#5eead4' })
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  await ui.unmount()

  for (const fallbackTask of [
    '- [ ] [link](https://example.com)',
    '- [ ] ~~unclosed',
  ]) {
    const fb = await $.ui.mount(input(fallbackTask))
    expect((await fb.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await fb.unmount()
  }
})

test('colors bold, italic, strikethrough, and task items in blockquotes with native fallback for unsafe syntax', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })

  const quote = [
    '> **bold quote** and *italic quote* and ~~strike quote~~',
    '>> nested **bold**',
    '> - [x] quoted **done**',
    '> - [ ] quoted *todo*',
  ].join('\n')

  const ui = await $.ui.mount(input(quote, { isFirstOfReply: false }))
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts.some(el => el.text === '> ')).toBe(true)
  expect(texts.some(el => el.text === '>> ')).toBe(true)
  expect(texts.some(el => el.text === '- ')).toBe(true)
  expect(texts.find(el => el.text === 'bold quote')?.props).toMatchObject({ color: '#ffbf69', bold: true })
  expect(texts.find(el => el.text === 'italic quote')?.props).toMatchObject({ color: '#b78bff', italic: true })
  expect(texts.find(el => el.text === 'strike quote')?.props).toMatchObject({ color: '#94a3b8', strikethrough: true })
  expect(texts.find(el => el.text === 'bold')?.props).toMatchObject({ color: '#ffbf69', bold: true })
  expect(texts.find(el => el.text === '[x]')?.props).toMatchObject({ color: '#9be564' })
  expect(texts.find(el => el.text === 'done')?.props).toMatchObject({ color: '#ffe0b2', bold: true })
  expect(texts.find(el => el.text === '[ ]')?.props).toMatchObject({ color: '#ff6b8b' })
  expect(texts.find(el => el.text === 'todo')?.props).toMatchObject({ color: '#d8c2ff', italic: true })
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  await ui.unmount()

  for (const fallbackQuote of [
    '> [link](https://example.com)',
    '>     indented code',
    '> **unfinished',
    '> # Quoted heading',
  ]) {
    const fb = await $.ui.mount(input(fallbackQuote))
    expect((await fb.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await fb.unmount()
  }
})

test('unsupported constructs delegate to native rendering', async ($, on) => {
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>native</Text> })
  const unsupported = [
    '> [link](https://example.com)',
    '    indented code',
    '\ttabbed code',
    'Heading\n==',
    'Heading\n--',
    'Heading\n---',
    '[link](https://example.com)',
    '```js\n**code**\n```',
  ]
  for (const text of unsupported) {
    const ui = await $.ui.mount(input(text))
    expect((await ui.find({ type: 'Text', text: /native/ }))?.text).toBe('native')
    await ui.unmount()
  }
})

test('uses lighter distinct colors for bold, italic, and strikethrough inside lists than outside lists', async ($) => {
  const doc = [
    '**para bold** *para italic* ~~para strike~~',
    '',
    '- **ul bold** *ul italic* ~~ul strike~~',
    '1. **ol bold** *ol italic* ~~ol strike~~',
    '- [ ] **task bold**',
    '- [x] *task italic* ~~task strike~~',
  ].join('\n')

  const ui = await $.ui.mount(input(doc, { isFirstOfReply: false }))
  const texts = await ui.findAll({ type: 'Text' })

  const paraBold = texts.find(el => el.text === 'para bold')
  const paraItalic = texts.find(el => el.text === 'para italic')
  const paraStrike = texts.find(el => el.text === 'para strike')

  expect(paraBold?.props).toMatchObject({ color: '#ffbf69', bold: true })
  expect(paraItalic?.props).toMatchObject({ color: '#b78bff', italic: true })
  expect(paraStrike?.props).toMatchObject({ color: '#94a3b8', strikethrough: true })

  for (const label of ['ul bold', 'ol bold', 'task bold']) {
    const el = texts.find(t => t.text === label)
    expect(el?.props).toMatchObject({ color: '#ffe0b2', bold: true })
    expect(el?.props.color).not.toBe(paraBold?.props.color)
  }

  for (const label of ['ul italic', 'ol italic', 'task italic']) {
    const el = texts.find(t => t.text === label)
    expect(el?.props).toMatchObject({ color: '#d8c2ff', italic: true })
    expect(el?.props.color).not.toBe(paraItalic?.props.color)
  }

  for (const label of ['ul strike', 'ol strike', 'task strike']) {
    const el = texts.find(t => t.text === label)
    expect(el?.props).toMatchObject({ color: '#cbd5e1', strikethrough: true })
    expect(el?.props.color).not.toBe(paraStrike?.props.color)
  }

  expect(texts.find(el => el.text === '[ ]')?.props).toMatchObject({ color: '#ff6b8b' })
  expect(texts.find(el => el.text === '[x]')?.props).toMatchObject({ color: '#9be564' })
  await ui.unmount()
})
