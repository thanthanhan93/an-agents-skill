# Markdown colors

Experimental assistant-message rendering using the vivid dark palette from [markdown-colorize](https://github.com/hadisd/markdown-colorize/blob/main/editor/styles.ts), with bold set to warm amber (`#ffbf69`, distinct from all heading, italic, inline code, and path colors) instead of orange (`#ff9a4d`, retained for H2) or cyan (`#4dd6f0`, retained for H5).
The hook changes display only and does not change model prompts or stored messages.

This prototype supports simple ATX headings, ordered and unordered lists, task lists (`[x]` green `#9be564`, `[ ]` red `#ff6b8b`), blockquotes, balanced emphasis and strikethrough (`#94a3b8`, with lighter variants `#ffe0b2`, `#d8c2ff`, and `#cbd5e1` inside lists), inline code (`#5eead4`), backtick-quoted paths (`#7c9cff`, with `file://` links on absolute paths), and GFM tables with cyan headers (`#4dd6f0`).
It renders those supported blocks with the palette and delegates unsupported blocks (links in paragraphs/lists/blockquotes, fences, HTML, setext headings, or tables/lists/blockquotes with unsupported syntax) to native `Markdown` elements; messages with cross-block link definitions or footnotes delegate as a whole.
It applies the dark palette on terminal surfaces only, preserves the first-reply bullet, and delegates summaries and non-terminal surfaces to the native renderer.
The parser does not implement full CommonMark, and streaming partial text may switch between native and custom rendering.
