'use client'
import React from 'react'
import { Box } from '@mui/material'

/** Ein Block der Antwort: Absatz oder Aufzählung. */
export type TextBlock =
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] }

const BULLET = /^\s*(?:[-*•])\s+(.*)$/

/**
 * Zerlegt Antworttext in Absätze und Aufzählungen (`- Punkt`). Leere Zeilen
 * trennen Absätze; aufeinanderfolgende Zeilen mit `- ` werden eine Liste.
 */
export function parseBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = []
  let para: string[] = []
  let list: string[] = []
  const flushPara = () => {
    if (para.length) blocks.push({ type: 'p', text: para.join('\n') })
    para = []
  }
  const flushList = () => {
    if (list.length) blocks.push({ type: 'ul', items: list })
    list = []
  }
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const bullet = BULLET.exec(line)
    if (bullet) {
      flushPara()
      list.push(bullet[1])
    } else if (line.trim() === '') {
      flushPara()
      flushList()
    } else {
      flushList()
      para.push(line)
    }
  }
  flushPara()
  flushList()
  return blocks
}

/** `**fett**` als `<strong>`; alles andere bleibt Text (React escaped es). */
export function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/\*\*([^*\n]+?)\*\*/g)
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <strong key={index}>{part}</strong>
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    )
  )
}

/**
 * Antwort des Assistenten als React-Elemente: Absätze, `- `-Listen und
 * **fett**. Kein HTML, keine Links - der Text kommt von einem Modell.
 */
export default function AssistentText({ text }: { text: string }) {
  const blocks = parseBlocks(text)
  return (
    <Box
      sx={{
        overflowWrap: 'anywhere',
        '& > * + *': { mt: 0.75 },
        '& p': { m: 0, whiteSpace: 'pre-wrap' },
        '& ul': { m: 0, pl: 2.5 },
        '& li': { pl: 0.25 },
        '& li + li': { mt: 0.25 },
        '& li::marker': { color: 'text.secondary' },
      }}
    >
      {blocks.map((block, index) =>
        block.type === 'p' ? (
          <p key={index}>{renderInline(block.text)}</p>
        ) : (
          <ul key={index}>
            {block.items.map((item, i) => (
              <li key={i}>{renderInline(item)}</li>
            ))}
          </ul>
        )
      )}
    </Box>
  )
}
