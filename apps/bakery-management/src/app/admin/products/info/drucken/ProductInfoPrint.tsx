'use client'

import React, { useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Alert, Box, Button } from '@mui/material'
import { Print as PrintIcon } from '@mui/icons-material'
import { CROSS_CONTAMINATION_NOTE } from '@bakery/shared/utils'
import { EmptyState, PageLayout } from '../../../../../components/layout'
import {
  A4_PORTRAIT_SX,
  a4PortraitPageCss,
} from '../../../../../components/layout/a4PortraitSheet'
import {
  PRODUCT_INFO_PATH,
  categoryLabel,
  type ProductInfo,
} from '../../../../../lib/productInfoApi'
import { ProductInfoDetails, productInfoDate } from '../ProductInfoDetails'

const PRINT_HIDDEN = { '@media print': { display: 'none' } } as const
const TOUCH = { minHeight: 44, minWidth: 44 } as const

// A4 abzüglich der @page-Ränder mit etwas Reserve für Drucker-Rundungen.
const PAGE_WIDTH = '183mm'
const PAGE_HEIGHT = '268mm'

type Layout = { pages: ProductInfo[][] } | { oversized: string[] }

export default function ProductInfoPrint({
  products,
  categories,
}: {
  products: ProductInfo[]
  categories: string[]
}) {
  const selected = products.filter(
    ({ category }) => categories.length === 0 || categories.includes(category)
  )
  const scope = categories.length
    ? categories.map(categoryLabel).join(' · ')
    : 'Gesamtes Sortiment'
  const [stand] = useState(() => productInfoDate.format(new Date()))
  const [layout, setLayout] = useState<Layout | null>(null)
  const sheet = useRef<HTMLDivElement>(null)

  // Die Vorschau und der Druck haben dieselbe Textbreite. So kann der
  // Browser die tatsächlichen Texthöhen messen, bevor wir Seiten umbrechen.
  useLayoutEffect(() => {
    if (layout || !sheet.current || selected.length === 0) return
    const root = sheet.current
    const blocks = root.querySelectorAll<HTMLElement>(
      '[data-product-info-block]'
    )
    const heightOf = (selector: string) =>
      root.querySelector(selector)?.getBoundingClientRect().height ?? 0
    const capacity = heightOf('[data-product-info-capacity]')
    let used = heightOf('header')
    let page: ProductInfo[] = []
    const pages = [page]
    const oversized: string[] = []
    blocks.forEach((element, index) => {
      const height = element.getBoundingClientRect().height
      const product = selected[index]
      if (height > capacity) {
        oversized.push(product.name)
        return
      }
      if (used + height > capacity) {
        page = []
        pages.push(page)
        used = 0
      }
      page.push(product)
      used += height
    })
    setLayout(oversized.length ? { oversized } : { pages })
  }, [layout, selected])

  const pages = layout && 'pages' in layout ? layout.pages : null
  return (
    <>
      <Box sx={PRINT_HIDDEN}>
        <PageLayout
          title="Infoblatt"
          subtitle={scope}
          actions={
            <>
              <Button component={Link} href={PRODUCT_INFO_PATH} sx={TOUCH}>
                Zur Produktinfo
              </Button>
              <Button
                variant="contained"
                startIcon={<PrintIcon />}
                disabled={!pages}
                onClick={() => window.print()}
                sx={TOUCH}
              >
                Drucken / als PDF speichern
              </Button>
            </>
          }
        >
          {selected.length === 0 && (
            <EmptyState title="Für diese Auswahl sind keine Produkte verfügbar." />
          )}
        </PageLayout>
      </Box>
      {layout && 'oversized' in layout && (
        <Alert severity="warning" sx={{ mt: 2 }}>
          Diese Produkte passen mit ihrem vollständigen Text auf kein einzelnes
          A4-Blatt: {layout.oversized.join(', ')}. Bitte die Angaben kürzen oder
          andere Kategorien wählen.
        </Alert>
      )}
      {selected.length > 0 && (!layout || pages) && (
        <Box
          sx={{
            overflowX: 'auto',
            mt: 3,
            '@media print': { overflow: 'visible', mt: 0 },
          }}
        >
          <Box
            ref={sheet}
            data-testid="product-info-sheet"
            sx={{
              ...A4_PORTRAIT_SX,
              minWidth: PAGE_WIDTH,
              boxSizing: 'border-box',
              fontSize: '10pt',
              // Feste Breite auch beim Messen auf einem schmalen Bildschirm.
              fontFamily: 'Arial, sans-serif',
              overflowWrap: 'anywhere',
              '@media print': A4_PORTRAIT_SX['@media print'],
              '& p': { m: '1mm 0 0' },
              '& small': { display: 'block' },
            }}
          >
            <style
              dangerouslySetInnerHTML={{
                __html: a4PortraitPageCss(`Produktinfo · Stand ${stand}`),
              }}
            />
            <Box
              data-product-info-capacity
              aria-hidden
              sx={{
                position: 'absolute',
                width: 0,
                height: PAGE_HEIGHT,
                visibility: 'hidden',
              }}
            />
            {(pages ?? [selected]).map((items, pageIndex) => (
              <Box
                key={pageIndex}
                data-product-info-page={pageIndex + 1}
                sx={{
                  width: PAGE_WIDTH,
                  height: PAGE_HEIGHT,
                  mx: 'auto',
                  '&:not(:last-child)': {
                    mb: '6mm',
                    borderBottom: '1px solid #9a9a9a',
                  },
                  '@media print': {
                    '&:not(:last-child)': {
                      breakAfter: 'page',
                      mb: 0,
                      borderBottom: 0,
                    },
                    ...(pages ? {} : { display: 'none' }),
                  },
                }}
              >
                {pageIndex === 0 && (
                  <Box component="header" sx={{ pb: '3mm' }}>
                    <Box component="h1" sx={{ m: 0, fontSize: '23pt' }}>
                      Produktinfo
                    </Box>
                    <p>
                      {scope} · Stand des Infoblatts {stand}
                    </p>
                    <p>{CROSS_CONTAMINATION_NOTE}</p>
                  </Box>
                )}
                {items.map((product) => (
                  <Box
                    key={product.id}
                    component="article"
                    data-product-info-block={product.id}
                    sx={{
                      breakInside: 'avoid',
                      borderTop: '1px solid #9a9a9a',
                      py: '2mm',
                    }}
                  >
                    <Box component="h2" sx={{ m: 0, fontSize: '13pt' }}>
                      {product.name}
                    </Box>
                    {(product.vegan !== null || !product.available) && (
                      <p>
                        {product.vegan === null
                          ? ''
                          : product.vegan
                          ? 'vegan'
                          : 'nicht vegan'}
                        {product.vegan !== null && !product.available && ' · '}
                        {!product.available && 'nicht verfügbar'}
                      </p>
                    )}
                    <ProductInfoDetails product={product} />
                  </Box>
                ))}
              </Box>
            ))}
          </Box>
        </Box>
      )}
    </>
  )
}
