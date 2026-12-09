import React, { useLayoutEffect, useRef } from 'react'
import { Box } from '@mui/material'
import {
  A4_PORTRAIT_SX,
  SECONDARY,
  a4PortraitPageCss,
} from '../../../../../components/layout/a4PortraitSheet'
import type {
  PriceListDoc,
  PriceListRow,
} from '../../../../../lib/priceListApi'

const SIGNS_PER_PAGE = 8
const SIGN_WIDTH = '105mm'
const SIGN_HEIGHT = '74mm'
const PAGE_WIDTH = '210mm'
const PAGE_HEIGHT = '296mm'
const PAGE_CSS = a4PortraitPageCss()

const SIGN_SX = {
  display: 'flex',
  flexDirection: 'column',
  breakInside: 'avoid',
  overflow: 'hidden',
  overflowWrap: 'anywhere',
  textAlign: 'center',
  p: '5mm 6mm 4mm',
  // Links, rechts und oben ist die Blattkante der Schnitt. Unten bleibt 1 mm
  // (4 × 74 = 296 mm), deshalb auch unter der letzten Reihe eine Linie.
  '&:nth-of-type(odd)': { borderRight: '0.25mm dashed #555' },
  borderBottom: '0.25mm dashed #555',
  '& h2': { m: 0, fontSize: '22pt', lineHeight: 1.08 },
  '& p': { m: '1.5mm 0 0' },
  '& small': { display: 'block' },
} as const

function PriceSign({ row, doc }: { row: PriceListRow; doc: PriceListDoc }) {
  const single = row.variants.length === 1
  const columns = row.variants.length > 3 ? 2 : row.variants.length
  return (
    <Box component="article" data-price-sign={row.key} sx={SIGN_SX}>
      <Box sx={{ my: 'auto', flexShrink: 0 }}>
        <h2>{row.name}</h2>
        {row.vegan === true && (
          <p>
            <strong>vegan</strong>
          </p>
        )}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            alignItems: 'start',
            gap: '1mm',
            my: '2mm',
          }}
        >
          {row.variants.map((variant) => (
            <div key={variant.productId}>
              {variant.label && <div>{variant.label}</div>}
              <Box
                component="strong"
                sx={{
                  fontSize: single ? '35pt' : columns === 2 ? '25pt' : '21pt',
                  lineHeight: 1.1,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {variant.priceText}
              </Box>
              {row.vegan !== true && variant.vegan === true && (
                <small>
                  <strong>vegan</strong>
                </small>
              )}
              {variant.note && <small>{variant.note}</small>}
            </div>
          ))}
        </Box>
        {row.allergens && (
          <p>
            {row.allergens.declared
              ? `Enthält: ${row.allergens.text}`
              : 'Allergene: bitte nachfragen'}
            {row.allergens.partial &&
              ' · Bei offenen Angaben bitte nachfragen.'}
          </p>
        )}
      </Box>
      <Box
        component="footer"
        sx={{ color: SECONDARY, fontSize: '8pt', pt: '1mm', flexShrink: 0 }}
      >
        Stand {doc.generatedOnText}
        {doc.validFromText && ` · Gültig ab ${doc.validFromText}`}
      </Box>
    </Box>
  )
}

export default function PriceSignsSheet({
  doc,
  onOverflow,
}: {
  doc: PriceListDoc
  onOverflow: (names: string[]) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const rows = doc.categories.flatMap(({ rows }) => rows)
  const pages: PriceListRow[][] = []
  for (let start = 0; start < rows.length; start += SIGNS_PER_PAGE) {
    pages.push(rows.slice(start, start + SIGNS_PER_PAGE))
  }

  // Vorschau und Druck verwenden dieselbe Textbreite. Passt der Inhalt
  // nicht auf ein Schild, wird der Druck gesperrt, bevor Angaben fehlen.
  useLayoutEffect(() => {
    const cards = Array.from(root.current?.querySelectorAll('article') ?? [])
    const names = new Map(
      doc.categories.flatMap(({ rows }) =>
        rows.map(({ key, name }) => [key, name] as const)
      )
    )
    const check = () => {
      if (!cards[0]?.clientWidth) return
      onOverflow(
        cards
          .filter(
            (card) =>
              card.scrollHeight > card.clientHeight ||
              card.scrollWidth > card.clientWidth
          )
          .map((card) => names.get(card.dataset['priceSign'] ?? '') ?? '')
      )
    }
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    for (const card of cards) {
      for (const part of Array.from(card.children)) observer.observe(part)
    }
    return () => observer.disconnect()
  }, [doc, onOverflow])

  return (
    <Box
      ref={root}
      sx={{
        ...A4_PORTRAIT_SX,
        width: PAGE_WIDTH,
        maxWidth: 'none',
        p: 0,
        border: 0,
        '@media (max-width: 900px)': { p: 0 },
      }}
    >
      <style>{PAGE_CSS}</style>
      {pages.map((page, index) => (
        <Box
          key={page[0].key}
          data-price-sign-page={index + 1}
          sx={{
            width: PAGE_WIDTH,
            height: PAGE_HEIGHT,
            display: 'grid',
            gridTemplateColumns: `repeat(2, ${SIGN_WIDTH})`,
            gridTemplateRows: `repeat(4, ${SIGN_HEIGHT})`,
            '&:not(:last-child)': {
              mb: '6mm',
              '@media print': { breakAfter: 'page', mb: 0 },
            },
          }}
        >
          {page.map((row) => (
            <PriceSign key={row.key} row={row} doc={doc} />
          ))}
        </Box>
      ))}
    </Box>
  )
}
