import type { Register } from 'claude-code'

const headings = ['#ff6b8b', '#ff9a4d', '#ffd24d', '#9be564', '#4dd6f0', '#b78bff']
const boldColor = '#ffbf69'
const italicColor = '#b78bff'
const codeColor = '#5eead4'
const pathColor = '#7c9cff'

type Span = { text: string, bold: boolean, italic: boolean, code?: 'code' | 'path', href?: string }
type Line = { heading: number, spans: Span[] }
type Block =
  | { kind: 'custom', line: Line }
  | { kind: 'blank' }
  | { kind: 'native', lines: string[] }

const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/
const LIST_START_RE = /^\s{0,3}(?:[-+*]\s|\d+[.)]\s)/
const SETEXT_RE = /^\s{0,3}(?:=+|-+)\s*$/
const THEMATIC_RE = /^\s{0,3}(?:[-*_]\s*){3,}$/
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/
const INDENTED_FENCE_RE = /^(?: {2,}|\t)\s*(`{3,}|~{3,})/
const ATX_HEADING_RE = /^(#{1,6}) +(.+?)\s*#*\s*$/
const HTML_START_RE = /^\s{0,3}<(?:\/?[a-zA-Z]|!--|!\[CDATA\[|\?)/

function isBlockStart(rawLines: string[], idx: number): boolean {
  const raw = rawLines[idx]!
  if (raw.trim() === '') return true
  if (/^(?: {4}|\t)/.test(raw)) return true
  if (FENCE_RE.test(raw) || ATX_HEADING_RE.test(raw) || /^\s{0,3}#{1,6}\s/.test(raw)) return true
  if (/^\s{0,3}>/.test(raw) || LIST_START_RE.test(raw) || HTML_START_RE.test(raw)) return true
  if (THEMATIC_RE.test(raw) || SETEXT_RE.test(raw)) return true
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

// Parse an ATX heading body or a full paragraph (possibly multi-line) of
// plain/emphasis/inline-code text. Returns null on unsupported inline syntax or unbalanced/ambiguous emphasis.
function parseInlineText(source: string, heading = 0): Line | null {
  if (heading === 0 && /^\s*(?:[-+*]\s|>|\d+[.)]\s|#{1,6}\s)/.test(source)) return null

  const spans: Span[] = []
  const stack: Array<{ marker: '*' | '_', count: number }> = []
  let start = 0
  const isBold = () => stack.some(s => s.count >= 2)
  const isItalic = () => stack.some(s => s.count === 1 || s.count === 3)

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
      if (i > start) spans.push({ text: source.slice(start, i), bold: isBold(), italic: isItalic() })
      let content = source.slice(end, close).replace(/\r?\n/g, ' ')
      if (content.length >= 2 && content.startsWith(' ') && content.endsWith(' ') && /\S/.test(content)) {
        content = content.slice(1, -1)
      }
      const { kind, href } = classifyCode(content)
      spans.push({ text: content, bold: isBold(), italic: isItalic(), code: kind, href })
      i = close + tickCount
      start = i
      continue
    }

    if (/[\[\]\\|<>~!&]/.test(ch)) return null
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

    if (i > start) spans.push({ text: source.slice(start, i), bold: isBold(), italic: isItalic() })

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

// Split a message into custom-colored lines and native <Markdown> blocks.
// Returns null when the whole message should delegate to next(e).
function parseBlocks(text: string): Block[] | null {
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
      rawBlocks.push({ kind: 'native', lines: blockLines })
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
      rawBlocks.push({ kind: 'native', lines: blockLines })
      continue
    }

    // GFM table.
    if (raw.includes('|') && i + 1 < rawLines.length && TABLE_SEP_RE.test(rawLines[i + 1]!)) {
      const blockLines = [raw, rawLines[i + 1]!]
      i += 2
      while (i < rawLines.length && rawLines[i]!.trim() !== '' && rawLines[i]!.includes('|')) {
        blockLines.push(rawLines[i]!)
        i++
      }
      rawBlocks.push({ kind: 'native', lines: blockLines })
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

  if (!rawBlocks.some(b => b.kind === 'custom')) return null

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

export const register: Register = on => {
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isSummary) return next(e)
    const blocks = parseBlocks(e.props.text)
    if (!blocks) return next(e)
    const { Box, Text, Markdown, Link } = $.ui.resolve(e)
    const body = (
      <Box flexDirection="column" flexGrow={1}>
        {blocks.map((block, blockIdx) => {
          if (block.kind === 'blank') return <Text key={`blank-${blockIdx}`}> </Text>
          if (block.kind === 'native') return <Markdown key={`md-${blockIdx}`} text={block.lines.join('\n')} />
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
                    const color =
                      span.code === 'path'
                        ? pathColor
                        : span.code === 'code'
                          ? codeColor
                          : span.italic
                            ? italicColor
                            : span.bold
                              ? boldColor
                              : undefined
                    const node = (
                      <Text
                        key={`span-${blockIdx}-${spanIdx}`}
                        color={color}
                        bold={span.bold || undefined}
                        italic={span.italic || undefined}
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
