import type { Register } from 'claude-code'

const headings = ['#ff6b8b', '#ff9a4d', '#ffd24d', '#9be564', '#4dd6f0', '#b78bff']
const boldColor = '#ffbf69'
const listBoldColor = '#ffe0b2'
const italicColor = '#b78bff'
const listItalicColor = '#d8c2ff'
const strikeColor = '#94a3b8'
const listStrikeColor = '#cbd5e1'
const taskCheckedColor = '#9be564'
const taskUncheckedColor = '#ff6b8b'
const codeColor = '#5eead4'
const pathColor = '#7c9cff'
const tableHeaderColor = '#4dd6f0'

type Span = {
  text: string
  bold: boolean
  italic: boolean
  strike?: boolean
  color?: string
  code?: 'code' | 'path'
  href?: string
  isLink?: boolean
  inList?: boolean
}
type Line = { heading: number, spans: Span[] }
type TableData = {
  headers: Span[][]
  rows: Span[][][]
  alignments: Array<'left' | 'center' | 'right'>
  colWidths: number[]
}
type Block =
  | { kind: 'custom', line: Line }
  | { kind: 'table', table: TableData }
  | { kind: 'blank' }
  | { kind: 'native', lines: string[] }

const TABLE_SEP_RE = /^(?=.*\|)\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/
const LIST_START_RE = /^\s{0,3}(?:[-+*]\s|\d+[.)]\s)/
const LIST_ITEM_RE = /^(\s*(?:[-+*]|\d+[.)])\s+)(.*)$/
const TASK_BOX_RE = /^(\[[ xX]\])((?:\s+.*)?)$/s
const BLOCKQUOTE_PREFIX_RE = /^(\s{0,3}(?:>\s?)+)(.*)$/
const SETEXT_RE = /^\s{0,3}(?:=+|-+)\s*$/
const THEMATIC_RE = /^\s{0,3}(?:[-*_]\s*){3,}$/
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/
const INDENTED_FENCE_RE = /^(?: {2,}|\t)\s*(`{3,}|~{3,})/
const ATX_HEADING_RE = /^(#{1,6}) +(.+?)\s*#*\s*$/
const HTML_START_RE = /^\s{0,3}<(?:\/?[a-zA-Z]|!--|!\[CDATA\[|\?)/

function isTableTerminator(raw: string): boolean {
  if (raw.trim() === '') return true
  if (/^(?: {4}|\t)/.test(raw)) return true
  if (FENCE_RE.test(raw) || ATX_HEADING_RE.test(raw) || /^\s{0,3}#{1,6}\s/.test(raw)) return true
  if (/^\s{0,3}>/.test(raw) || LIST_START_RE.test(raw)) return true
  if (THEMATIC_RE.test(raw) || SETEXT_RE.test(raw)) return true
  if (/^\s{0,3}(?:<!--|<\/?(?:pre|script|style|textarea|details|div|table|section|article|blockquote|ul|ol)(?:[\s>]|$))/i.test(raw)) return true
  return false
}

function isBlockStart(rawLines: string[], idx: number): boolean {
  const raw = rawLines[idx]!
  if (isTableTerminator(raw) || HTML_START_RE.test(raw)) return true
  if (raw.includes('|') && idx + 1 < rawLines.length && TABLE_SEP_RE.test(rawLines[idx + 1]!)) return true
  return false
}

function classifyCode(text: string): { kind: 'code' | 'path'; href?: string } {
  if (!text || /[\s()[\]{};=|&<>?*$"'`]/.test(text) || /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(text)) {
    return { kind: 'code' }
  }
  const base = text.replace(/(?::\d+(?::\d+)?|#L\d+(?:C\d+)?(?:-L\d+(?:C\d+)?)?)$/, '')
  if (!base) return { kind: 'code' }

  // Absolute path: require a single leading '/' (reject UNC '//...' paths) and at least
  // 2 slashes (/usr/bin) or a file extension (/foo.ts) so slash commands like /exit stay inline code.
  if (base.startsWith('/')) {
    if (base.startsWith('//')) return { kind: 'code' }
    const rest = base.slice(1)
    if (!rest) return { kind: 'code' }
    if (rest.includes('/') || /\.[a-zA-Z0-9]{1,10}$/.test(rest)) {
      const encoded = base.split('/').map(encodeURIComponent).join('/')
      return { kind: 'path', href: `file://${encoded}` }
    }
    return { kind: 'code' }
  }

  if (base.startsWith('./') || base.startsWith('../') || base.startsWith('~/')) {
    return base.length > (base.startsWith('../') ? 3 : 2) ? { kind: 'path' } : { kind: 'code' }
  }

  // Relative path with '/': require 2+ slashes, trailing '/', dot-dir prefix, or file extension
  // so ratios/MIME types like a/b or text/plain stay inline code.
  if (base.includes('/')) {
    const slashCount = base.split('/').length - 1
    if (
      slashCount >= 2 ||
      base.endsWith('/') ||
      base.startsWith('.') ||
      /\.[a-zA-Z0-9]{1,10}$/.test(base)
    ) {
      return { kind: 'path' }
    }
  }

  return { kind: 'code' }
}

// Parse an ATX heading body, a full paragraph, or (with allowLinks) a table cell.
// Returns null on unsupported inline syntax or unbalanced/ambiguous emphasis.
function parseInlineText(source: string, heading = 0, allowLinks = false): Line | null {
  if (heading === 0 && !allowLinks && /^\s*(?:[-+*]\s|>|\d+[.)]\s|#{1,6}\s)/.test(source)) return null

  const spans: Span[] = []
  const stack: Array<{ marker: '*' | '_' | '~~', count: number }> = []
  let start = 0
  const isBold = () => stack.some(s => s.marker !== '~~' && s.count >= 2)
  const isItalic = () => stack.some(s => s.marker !== '~~' && (s.count === 1 || s.count === 3))
  const isStrike = () => stack.some(s => s.marker === '~~')

  for (let i = 0; i < source.length;) {
    const ch = source[i]!
    if (ch === '`') {
      let end = i
      while (source[end] === '`') end++
      const tickCount = end - i
      let close = -1
      for (let j = end; j < source.length;) {
        if (source[j] !== '`') { j++; continue }
        let closeEnd = j
        while (source[closeEnd] === '`') closeEnd++
        if (closeEnd - j === tickCount) {
          close = j
          break
        }
        j = closeEnd
      }
      if (close === -1) return null
      if (i > start) spans.push({ text: source.slice(start, i), bold: isBold(), italic: isItalic(), strike: isStrike() })
      let content = source.slice(end, close).replace(/\r?\n/g, ' ')
      if (content.length >= 2 && content.startsWith(' ') && content.endsWith(' ') && /\S/.test(content)) {
        content = content.slice(1, -1)
      }
      const { kind, href } = classifyCode(content)
      spans.push({ text: content, bold: isBold(), italic: isItalic(), strike: isStrike(), code: kind, href })
      i = close + tickCount
      start = i
      continue
    }

    if (allowLinks && ch === '[') {
      const openMatch = /^\[([^\[\]]+)\]\(/.exec(source.slice(i))
      if (!openMatch) return null
      const urlStart = i + openMatch[0].length
      let depth = 1
      let urlEnd = -1
      for (let k = urlStart; k < source.length; k++) {
        const u = source[k]!
        if (/[\s\x00-\x1f\x7f\\<>]/.test(u)) return null
        if (u === '(') depth++
        else if (u === ')') {
          depth--
          if (depth === 0) {
            urlEnd = k
            break
          }
        }
      }
      if (urlEnd === -1) return null
      const url = source.slice(urlStart, urlEnd)
      if (!/^(?:https?:\/\/|file:\/\/).+$/.test(url)) return null
      if (/^file:\/\//i.test(url) && !/^file:\/\/(?:localhost)?\/(?!\/)/i.test(url)) return null
      const labelParsed = parseInlineText(openMatch[1]!, 0, false)
      if (!labelParsed) return null
      if (i > start) spans.push({ text: source.slice(start, i), bold: isBold(), italic: isItalic(), strike: isStrike() })
      for (const ls of labelParsed.spans) {
        spans.push({
          ...ls,
          bold: isBold() || ls.bold,
          italic: isItalic() || ls.italic,
          strike: isStrike() || ls.strike,
          href: url,
          isLink: true,
        })
      }
      i = urlEnd + 1
      start = i
      continue
    }

    if (/[\[\]\\<>!&]/.test(ch) || (!allowLinks && ch === '|')) return null
    if (ch === '~') {
      let end = i
      while (source[end] === '~') end++
      const count = end - i
      if (count !== 2) return null
      const beforeSpace = i === 0 || /\s/.test(source[i - 1]!)
      const afterSpace = end === source.length || /\s/.test(source[end]!)
      if (beforeSpace && afterSpace) return null
      if (i > start) spans.push({ text: source.slice(start, i), bold: isBold(), italic: isItalic(), strike: isStrike() })
      const canClose = !beforeSpace && stack.length > 0 && stack[stack.length - 1]!.marker === '~~'
      if (canClose) {
        stack.pop()
      } else {
        if (afterSpace || isStrike()) return null
        stack.push({ marker: '~~', count: 2 })
      }
      i = end
      start = end
      continue
    }
    if (ch !== '*' && ch !== '_') { i++; continue }
    const marker = ch
    let end = i
    while (source[end] === marker) end++
    const count = end - i
    if (count > 3 || (marker === '_' && i > 0 && /\w/.test(source[i - 1]!) && /\w/.test(source[end] || ''))) return null

    const beforeSpace = i === 0 || /\s/.test(source[i - 1]!)
    const afterSpace = end === source.length || /\s/.test(source[end]!)
    if (beforeSpace && afterSpace) {
      i = end
      continue
    }

    if (i > start) spans.push({ text: source.slice(start, i), bold: isBold(), italic: isItalic(), strike: isStrike() })

    const canClose = !beforeSpace && stack.length > 0 && stack[stack.length - 1]!.marker === marker
    if (canClose) {
      let rem = count
      while (rem > 0 && stack.length > 0 && stack[stack.length - 1]!.marker === marker) {
        const top = stack[stack.length - 1]!
        if (top.count <= rem) {
          rem -= top.count
          stack.pop()
        } else {
          top.count -= rem
          rem = 0
        }
      }
      if (rem > 0) {
        if (afterSpace) return null
        stack.push({ marker, count: rem })
      }
    } else {
      if (afterSpace) return null
      stack.push({ marker, count })
    }
    i = end
    start = end
  }
  if (stack.length > 0) return null
  if (start < source.length) spans.push({ text: source.slice(start), bold: false, italic: false })
  return { heading, spans }
}

function hasOddTrailingBackslashes(str: string, beforeIdx: number): boolean {
  let count = 0
  for (let k = beforeIdx - 1; k >= 0 && str[k] === '\\'; k--) count++
  return count % 2 === 1
}

const graphemeSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null

function isWideCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x2329 || cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3040 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0xa4cf) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6b) ||
    (cp >= 0xff01 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
}

// Compute terminal column width for printable text (supporting NFC/NFD Vietnamese
// and CJK wide characters). Returns null for emoji/ZWJ/control sequences whose
// terminal width cannot be proven consistently.
function displayWidth(text: string): number | null {
  if (/[\x00-\x1f\x7f]/.test(text)) return null
  if (/[\u200d\ufe0f]|\p{Extended_Pictographic}|[\u{1f1e6}-\u{1f1ff}]/u.test(text)) return null

  const segments = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(text), s => s.segment)
    : Array.from(text)

  let width = 0
  for (const seg of segments) {
    const stripped = seg.replace(/[\p{M}\p{Cf}]/gu, '')
    if (!stripped) continue
    const cp = stripped.codePointAt(0)!
    width += isWideCodePoint(cp) ? 2 : 1
  }
  return width
}

function splitTableRow(raw: string): string[] | null {
  let s = raw.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !hasOddTrailingBackslashes(s, s.length - 1)) s = s.slice(0, -1)

  const cells: string[] = []
  let cur = ''
  let inTicks = 0
  for (let i = 0; i < s.length;) {
    const ch = s[i]!
    if (ch === '`') {
      let end = i
      while (s[end] === '`') end++
      const len = end - i
      if (inTicks === 0) inTicks = len
      else if (inTicks === len) inTicks = 0
      cur += s.slice(i, end)
      i = end
      continue
    }
    if (ch === '\\' && s[i + 1] === '|') {
      if (inTicks > 0) return null
      cur += '|'
      i += 2
      continue
    }
    if (ch === '\\' && s[i + 1] === '\\') {
      cur += '\\\\'
      i += 2
      continue
    }
    if (ch === '|') {
      cells.push(cur.trim())
      cur = ''
      inTicks = 0
      i++
      continue
    }
    cur += ch
    i++
  }
  cells.push(cur.trim())
  return cells
}

function parseTable(lines: string[], maxColumns?: number): TableData | null {
  if (lines.length < 2) return null
  const headerRaw = splitTableRow(lines[0]!)
  const sepRaw = splitTableRow(lines[1]!)
  if (!headerRaw || !sepRaw || headerRaw.length === 0 || headerRaw.length !== sepRaw.length) return null

  const alignments = sepRaw.map(cell => {
    if (!/^:?-{3,}:?$/.test(cell)) return null
    if (cell.startsWith(':') && cell.endsWith(':')) return 'center' as const
    if (cell.endsWith(':')) return 'right' as const
    return 'left' as const
  })
  if (alignments.some(a => a === null)) return null
  const validAlignments = alignments as Array<'left' | 'center' | 'right'>

  const headers: Span[][] = []
  for (const cell of headerRaw) {
    const parsed = parseInlineText(cell, 0, true)
    if (!parsed) return null
    headers.push(parsed.spans)
  }

  const rows: Span[][][] = []
  for (const line of lines.slice(2)) {
    const rawCells = splitTableRow(line)
    if (!rawCells || rawCells.length > validAlignments.length) return null
    const row: Span[][] = []
    for (let c = 0; c < validAlignments.length; c++) {
      const cell = rawCells[c] ?? ''
      const parsed = parseInlineText(cell, 0, true)
      if (!parsed) return null
      row.push(parsed.spans)
    }
    rows.push(row)
  }

  const spanWidth = (spans: Span[]): number | null => {
    let total = 0
    for (const s of spans) {
      const w = displayWidth(s.text)
      if (w === null) return null
      total += w
    }
    return total
  }
  const colWidths: number[] = []
  for (let c = 0; c < validAlignments.length; c++) {
    const hw = spanWidth(headers[c]!)
    if (hw === null) return null
    let maxW = Math.max(1, hw)
    for (const r of rows) {
      const rw = spanWidth(r[c]!)
      if (rw === null) return null
      if (rw > maxW) maxW = rw
    }
    colWidths.push(maxW)
  }
  const totalWidth = 1 + colWidths.reduce((sum, w) => sum + w + 3, 0)
  if (maxColumns !== undefined && totalWidth > maxColumns) return null

  return { headers, rows, alignments: validAlignments, colWidths }
}

function parseListItemSpans(prefix: string, bodyText: string): Span[] | null {
  const taskMatch = TASK_BOX_RE.exec(bodyText)
  if (taskMatch) {
    const box = taskMatch[1]!
    const parsed = parseInlineText(taskMatch[2] ?? '')
    if (!parsed) return null
    const boxColor = box === '[ ]' ? taskUncheckedColor : taskCheckedColor
    return [
      { text: prefix, bold: false, italic: false },
      { text: box, bold: false, italic: false, color: boxColor },
      ...parsed.spans.map(s => ({ ...s, inList: true })),
    ]
  }
  const parsed = parseInlineText(bodyText)
  if (!parsed) return null
  return [{ text: prefix, bold: false, italic: false }, ...parsed.spans.map(s => ({ ...s, inList: true }))]
}

function parseListBlock(blockLines: string[]): Block[] | null {
  const blocks: Block[] = []
  let currentPrefix: string | null = null
  let currentBody: string[] = []

  const flushItem = (): boolean => {
    if (currentPrefix === null) return true
    const spans = parseListItemSpans(currentPrefix, currentBody.join('\n'))
    if (!spans) return false
    blocks.push({ kind: 'custom', line: { heading: 0, spans } })
    currentPrefix = null
    currentBody = []
    return true
  }

  for (const raw of blockLines) {
    if (raw.trim() === '') {
      if (!flushItem()) return null
      blocks.push({ kind: 'blank' })
      continue
    }
    if (
      FENCE_RE.test(raw) ||
      INDENTED_FENCE_RE.test(raw) ||
      HTML_START_RE.test(raw) ||
      /^\s*(?:>|#{1,6}\s)/.test(raw) ||
      THEMATIC_RE.test(raw) ||
      SETEXT_RE.test(raw) ||
      TABLE_SEP_RE.test(raw)
    ) {
      return null
    }
    const match = LIST_ITEM_RE.exec(raw)
    if (match) {
      if (!flushItem()) return null
      currentPrefix = match[1]!
      currentBody = [match[2]!]
      continue
    }
    if (currentPrefix === null) return null
    currentBody.push(raw)
  }

  if (!flushItem()) return null
  return blocks.length > 0 ? blocks : null
}

function parseBlockquoteBlock(blockLines: string[]): Block[] | null {
  const blocks: Block[] = []
  for (const raw of blockLines) {
    const match = BLOCKQUOTE_PREFIX_RE.exec(raw)
    if (!match) return null
    const prefix = match[1]!
    const content = match[2]!
    if (content.trim() === '') {
      blocks.push({ kind: 'custom', line: { heading: 0, spans: [{ text: prefix, bold: false, italic: false }] } })
      continue
    }
    if (
      FENCE_RE.test(content) ||
      HTML_START_RE.test(content) ||
      /^(?: {4}|\t)/.test(content) ||
      /^\s*#{1,6}\s/.test(content) ||
      THEMATIC_RE.test(content) ||
      SETEXT_RE.test(content) ||
      TABLE_SEP_RE.test(content)
    ) {
      return null
    }
    const listMatch = LIST_ITEM_RE.exec(content)
    const innerSpans = listMatch
      ? parseListItemSpans(listMatch[1]!, listMatch[2]!)
      : parseInlineText(content)?.spans ?? null
    if (!innerSpans) return null
    blocks.push({
      kind: 'custom',
      line: {
        heading: 0,
        spans: [{ text: prefix, bold: false, italic: false }, ...innerSpans],
      },
    })
  }
  return blocks.length > 0 ? blocks : null
}

// Split a message into custom-colored lines, tables, and native <Markdown> blocks.
// Returns null when the whole message should delegate to next(e).
function parseBlocks(text: string, maxColumns?: number): Block[] | null {
  if (!text) return null
  // Cross-block link definitions or footnotes require whole-document resolution.
  if (/^\s{0,3}\[[^\]]+\]:\s*\S/m.test(text) || /\[\^[^\]]+\]/.test(text)) return null

  const rawLines = text.split('\n')
  const rawBlocks: Block[] = []

  for (let i = 0; i < rawLines.length;) {
    const raw = rawLines[i]!

    // Fenced code block (keep through closing fence, or EOF while streaming).
    const fence = FENCE_RE.exec(raw)
    if (fence) {
      const marker = fence[1]!
      const closeRe = new RegExp(`^\\s{0,3}${marker[0]}{${marker.length},}\\s*$`)
      const blockLines = [raw]
      i++
      while (i < rawLines.length) {
        const cur = rawLines[i]!
        blockLines.push(cur)
        i++
        if (closeRe.test(cur)) break
      }
      rawBlocks.push({ kind: 'native', lines: blockLines })
      continue
    }

    // Indented code block.
    if (/^(?: {4}|\t)/.test(raw)) {
      const blockLines = [raw]
      i++
      while (i < rawLines.length) {
        const cur = rawLines[i]!
        if (/^(?: {4}|\t)/.test(cur)) {
          blockLines.push(cur)
          i++
        } else if (cur.trim() === '' && i + 1 < rawLines.length && /^(?: {4}|\t)/.test(rawLines[i + 1]!)) {
          blockLines.push(cur)
          i++
        } else {
          break
        }
      }
      rawBlocks.push({ kind: 'native', lines: blockLines })
      continue
    }

    // Blockquote (stop before adjacent non-quote block starts like headings or fences).
    if (/^\s{0,3}>/.test(raw)) {
      const blockLines = [raw]
      i++
      while (i < rawLines.length) {
        const cur = rawLines[i]!
        if (cur.trim() === '') break
        if (!/^\s{0,3}>/.test(cur) && isBlockStart(rawLines, i)) break
        blockLines.push(cur)
        i++
      }
      const parsedQuote = parseBlockquoteBlock(blockLines)
      if (parsedQuote) {
        rawBlocks.push(...parsedQuote)
      } else {
        rawBlocks.push({ kind: 'native', lines: blockLines })
      }
      continue
    }

    // Thematic break (must be checked before lists so '* * *' and '- - -' are not parsed as list items).
    if (THEMATIC_RE.test(raw)) {
      rawBlocks.push({ kind: 'native', lines: [raw] })
      i++
      continue
    }

    // Ordered or unordered list (including indented fenced code, continuations, and loose-list blanks).
    if (LIST_START_RE.test(raw)) {
      const blockLines = [raw]
      i++
      while (i < rawLines.length) {
        const cur = rawLines[i]!
        if (cur.trim() === '') {
          let j = i + 1
          while (j < rawLines.length && rawLines[j]!.trim() === '') j++
          if (j < rawLines.length && (LIST_START_RE.test(rawLines[j]!) || /^(?: {2,}|\t)/.test(rawLines[j]!))) {
            while (i < j) {
              blockLines.push(rawLines[i]!)
              i++
            }
            continue
          }
          break
        }
        const nestedFence = INDENTED_FENCE_RE.exec(cur)
        if (nestedFence) {
          const marker = nestedFence[1]!
          const closeRe = new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`)
          blockLines.push(cur)
          i++
          while (i < rawLines.length) {
            const fenceLine = rawLines[i]!
            blockLines.push(fenceLine)
            i++
            if (closeRe.test(fenceLine)) break
          }
          continue
        }
        if (!/^(?: {2,}|\t)/.test(cur) && !LIST_START_RE.test(cur) && isBlockStart(rawLines, i)) break
        blockLines.push(cur)
        i++
      }
      const parsedList = parseListBlock(blockLines)
      if (parsedList) {
        rawBlocks.push(...parsedList)
      } else {
        rawBlocks.push({ kind: 'native', lines: blockLines })
      }
      continue
    }

    // GFM table.
    if (raw.includes('|') && i + 1 < rawLines.length && TABLE_SEP_RE.test(rawLines[i + 1]!)) {
      const blockLines = [raw, rawLines[i + 1]!]
      i += 2
      while (i < rawLines.length && rawLines[i]!.trim() !== '' && rawLines[i]!.includes('|') && !isTableTerminator(rawLines[i]!)) {
        blockLines.push(rawLines[i]!)
        i++
      }
      const table = parseTable(blockLines, maxColumns)
      if (table) {
        rawBlocks.push({ kind: 'table', table })
      } else {
        rawBlocks.push({ kind: 'native', lines: blockLines })
      }
      continue
    }

    // HTML comment or block (keep multiline comments and container/raw tags intact across blank lines).
    if (HTML_START_RE.test(raw)) {
      const blockLines = [raw]
      i++
      if (/^\s{0,3}<!--/.test(raw)) {
        if (!raw.includes('-->')) {
          while (i < rawLines.length) {
            const cur = rawLines[i]!
            blockLines.push(cur)
            i++
            if (cur.includes('-->')) break
          }
        }
      } else {
        const openTag = /^\s{0,3}<([a-zA-Z][a-zA-Z0-9-]*)(?:[\s>]|$)/.exec(raw)
        const tag = openTag?.[1]?.toLowerCase()
        const voidOrSelfClosing = !tag || /\/\s*>/.test(raw) || new RegExp(`</${tag}\\s*>`, 'i').test(raw)
        if (!voidOrSelfClosing && /^(?:pre|script|style|textarea|details|div|table|section|article|blockquote|ul|ol)$/i.test(tag)) {
          const closeTagRe = new RegExp(`</${tag}\\s*>`, 'i')
          while (i < rawLines.length) {
            const cur = rawLines[i]!
            blockLines.push(cur)
            i++
            if (closeTagRe.test(cur)) break
          }
        } else {
          while (i < rawLines.length && rawLines[i]!.trim() !== '') {
            blockLines.push(rawLines[i]!)
            i++
          }
        }
      }
      rawBlocks.push({ kind: 'native', lines: blockLines })
      continue
    }

    if (raw.trim() === '') {
      rawBlocks.push({ kind: 'blank' })
      i++
      continue
    }

    // ATX heading (single line).
    const heading = ATX_HEADING_RE.exec(raw)
    if (heading) {
      const line = parseInlineText(heading[2]!, heading[1]!.length)
      if (line) {
        rawBlocks.push({ kind: 'custom', line })
      } else {
        rawBlocks.push({ kind: 'native', lines: [raw] })
      }
      i++
      continue
    }

    // Thematic break or standalone setext underline.
    if (THEMATIC_RE.test(raw) || SETEXT_RE.test(raw)) {
      rawBlocks.push({ kind: 'native', lines: [raw] })
      i++
      continue
    }

    // Wrapped paragraph: collect contiguous non-block lines as one unit.
    const paraLines = [raw]
    i++
    while (i < rawLines.length && !isBlockStart(rawLines, i)) {
      paraLines.push(rawLines[i]!)
      i++
    }
    if (i < rawLines.length && SETEXT_RE.test(rawLines[i]!)) {
      paraLines.push(rawLines[i]!)
      i++
      rawBlocks.push({ kind: 'native', lines: paraLines })
      continue
    }
    const para = parseInlineText(paraLines.join('\n'))
    if (para) {
      rawBlocks.push({ kind: 'custom', line: para })
    } else {
      rawBlocks.push({ kind: 'native', lines: paraLines })
    }
  }

  if (!rawBlocks.some(b => b.kind === 'custom' || b.kind === 'table')) return null

  // Merge adjacent native blocks (and blank lines between them) so native
  // Markdown renders multi-block sections seamlessly.
  const merged: Block[] = []
  for (let idx = 0; idx < rawBlocks.length; idx++) {
    const b = rawBlocks[idx]!
    if (b.kind === 'native') {
      const prev = merged[merged.length - 1]
      if (prev && prev.kind === 'native') {
        prev.lines.push(...b.lines)
      } else {
        merged.push({ kind: 'native', lines: [...b.lines] })
      }
    } else if (b.kind === 'blank') {
      const prev = merged[merged.length - 1]
      const nextBlock = rawBlocks[idx + 1]
      if (prev && prev.kind === 'native' && nextBlock && nextBlock.kind === 'native') {
        prev.lines.push('')
      } else {
        merged.push(b)
      }
    } else {
      merged.push(b)
    }
  }
  return merged
}

function spanColor(span: Span): string | undefined {
  if (span.color) return span.color
  if (span.code === 'path' || span.isLink) return pathColor
  if (span.code === 'code') return codeColor
  if (span.italic) return span.inList ? listItalicColor : italicColor
  if (span.bold) return span.inList ? listBoldColor : boldColor
  if (span.strike) return span.inList ? listStrikeColor : strikeColor
  return undefined
}

export const register: Register = on => {
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isSummary) return next(e)
    const availableColumns =
      e.viewport?.columns !== undefined
        ? Math.max(0, e.viewport.columns - (e.props.isFirstOfReply ? 2 : 0))
        : undefined
    const blocks = parseBlocks(e.props.text, availableColumns)
    if (!blocks) return next(e)
    const { Box, Text, Markdown, Link } = $.ui.resolve(e)
    const body = (
      <Box flexDirection="column" flexGrow={1}>
        {blocks.map((block, blockIdx) => {
          if (block.kind === 'blank') return <Text key={`blank-${blockIdx}`}> </Text>
          if (block.kind === 'native') return <Markdown key={`md-${blockIdx}`} text={block.lines.join('\n')} />
          if (block.kind === 'table') {
            const { headers, rows, alignments, colWidths } = block.table
            const topBorder = `┌${colWidths.map(w => '─'.repeat(w + 2)).join('┬')}┐`
            const midBorder = `├${colWidths.map(w => '─'.repeat(w + 2)).join('┼')}┤`
            const botBorder = `└${colWidths.map(w => '─'.repeat(w + 2)).join('┴')}┘`
            const renderCell = (spans: Span[], colIdx: number, rowKey: string, isHeader: boolean) => {
              const vis = spans.reduce((s, sp) => s + (displayWidth(sp.text) ?? sp.text.length), 0)
              const pad = Math.max(0, colWidths[colIdx]! - vis)
              const align = alignments[colIdx]!
              const leftPad = align === 'right' ? pad : align === 'center' ? Math.floor(pad / 2) : 0
              const rightPad = pad - leftPad
              return (
                <Text key={`${rowKey}-c${colIdx}`}>
                  {leftPad > 0 ? ' '.repeat(leftPad) : null}
                  {spans.map((span, spIdx) => {
                    const color = isHeader ? tableHeaderColor : spanColor(span)
                    const node = (
                      <Text
                        key={`${rowKey}-c${colIdx}-s${spIdx}`}
                        color={color}
                        bold={isHeader || span.bold || undefined}
                        italic={span.italic || undefined}
                        strikethrough={span.strike || undefined}
                        underline={span.isLink || undefined}
                      >
                        {span.text}
                      </Text>
                    )
                    return span.href ? (
                      <Link key={`${rowKey}-c${colIdx}-l${spIdx}`} href={span.href}>
                        {node}
                      </Link>
                    ) : node
                  })}
                  {rightPad > 0 ? ' '.repeat(rightPad) : null}
                </Text>
              )
            }
            const renderRow = (cells: Span[][], rowKey: string, isHeader: boolean) => (
              <Text key={rowKey}>
                <Text dimColor>│ </Text>
                {cells.map((cell, colIdx) => (
                  <Text key={`${rowKey}-wrap-${colIdx}`}>
                    {colIdx > 0 ? <Text dimColor> │ </Text> : null}
                    {renderCell(cell, colIdx, rowKey, isHeader)}
                  </Text>
                ))}
                <Text dimColor> │</Text>
              </Text>
            )
            return (
              <Box key={`table-${blockIdx}`} flexDirection="column">
                <Text key={`t-${blockIdx}-top`} dimColor>{topBorder}</Text>
                {renderRow(headers, `t-${blockIdx}-hdr`, true)}
                {rows.length > 0 ? <Text key={`t-${blockIdx}-mid`} dimColor>{midBorder}</Text> : null}
                {rows.map((row, rowIdx) => renderRow(row, `t-${blockIdx}-r${rowIdx}`, false))}
                <Text key={`t-${blockIdx}-bot`} dimColor>{botBorder}</Text>
              </Box>
            )
          }
          const { line } = block
          return (
            <Text
              key={`line-${blockIdx}`}
              color={line.heading ? headings[line.heading - 1] : undefined}
              bold={line.heading > 0 || undefined}
            >
              {line.spans.length === 0
                ? ' '
                : line.spans.map((span, spanIdx) => {
                    const color = spanColor(span)
                    const node = (
                      <Text
                        key={`span-${blockIdx}-${spanIdx}`}
                        color={color}
                        bold={span.bold || undefined}
                        italic={span.italic || undefined}
                        strikethrough={span.strike || undefined}
                      >
                        {span.text}
                      </Text>
                    )
                    if (span.href) {
                      return (
                        <Link key={`link-${blockIdx}-${spanIdx}`} href={span.href}>
                          {node}
                        </Link>
                      )
                    }
                    return node
                  })}
            </Text>
          )
        })}
      </Box>
    )
    if (!e.props.isFirstOfReply) return body
    return (
      <Box flexDirection="row">
        <Text>● </Text>
        {body}
      </Box>
    )
  })
}
