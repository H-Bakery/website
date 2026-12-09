'use client'

import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { Print as PrintIcon } from '@mui/icons-material'
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageLayout,
} from '../../../../components/layout'
import {
  PRODUCT_INFO_PATH,
  categoryLabel,
  fetchProductInfo,
  type ProductInfo,
} from '../../../../lib/productInfoApi'
import { normalizeSearch } from '../../../../lib/productSearch'
import { errorText } from '../../partners/errorText'
import { ProductInfoDetails } from './ProductInfoDetails'
import ProductInfoPrint from './drucken/ProductInfoPrint'

const TOUCH = { minHeight: 44, minWidth: 44 } as const

type State =
  | { phase: 'loading' }
  | { phase: 'loaded'; products: ProductInfo[] }
  | { phase: 'error'; message: string }

export default function ProductInfoClient({
  printCategories,
}: { printCategories?: string[] } = {}) {
  const [state, setState] = useState<State>({ phase: 'loading' })
  const load = useCallback(async () => {
    setState({ phase: 'loading' })
    try {
      setState({ phase: 'loaded', products: await fetchProductInfo() })
    } catch (error) {
      setState({
        phase: 'error',
        message: errorText(
          error,
          'Die Produktinfo konnte nicht geladen werden.'
        ),
      })
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const title = printCategories ? 'Infoblatt' : 'Produktinfo'
  if (state.phase === 'loading') {
    return (
      <PageLayout title={title}>
        <LoadingState label="Produktinfo wird geladen …" />
      </PageLayout>
    )
  }
  if (state.phase === 'error') {
    return (
      <PageLayout title={title}>
        <ErrorState message={state.message} onRetry={load} />
      </PageLayout>
    )
  }
  return printCategories ? (
    <ProductInfoPrint products={state.products} categories={printCategories} />
  ) : (
    <ProductInfoCatalogue products={state.products} />
  )
}

export function ProductInfoCatalogue({
  products,
}: {
  products: ProductInfo[]
}) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const categories = Array.from(
    new Set(products.map(({ category }) => category))
  )
  const simplified = normalizeSearch(query)
  const visible = products.filter(
    ({ name, category }) =>
      (selected.length === 0 || selected.includes(category)) &&
      normalizeSearch(name).includes(simplified)
  )
  const categoryQuery = new URLSearchParams()
  if (selected.length > 0) categoryQuery.set('categories', selected.join(','))
  const printHref = `${PRODUCT_INFO_PATH}/drucken${
    selected.length ? `?${categoryQuery}` : ''
  }`

  return (
    <PageLayout
      title="Produktinfo"
      subtitle="Freigegebener Stand aus dem Sortiment"
      actions={
        <Button
          component={Link}
          href={printHref}
          startIcon={<PrintIcon />}
          variant="outlined"
          sx={TOUCH}
        >
          Infoblatt vorbereiten
        </Button>
      }
    >
      <TextField
        label="Produktname suchen"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        sx={{ maxWidth: 440 }}
      />
      {categories.length > 0 && (
        <Stack
          direction="row"
          role="group"
          aria-label="Kategorien"
          sx={{ flexWrap: 'wrap', gap: 1 }}
        >
          <Chip
            label="Alle Kategorien"
            aria-pressed={selected.length === 0}
            color={selected.length === 0 ? 'primary' : 'default'}
            onClick={() => setSelected([])}
            sx={TOUCH}
          />
          {categories.map((category) => (
            <Chip
              key={category}
              label={categoryLabel(category)}
              aria-pressed={selected.includes(category)}
              color={selected.includes(category) ? 'primary' : 'default'}
              onClick={() =>
                setSelected((previous) =>
                  previous.includes(category)
                    ? previous.filter((item) => item !== category)
                    : [...previous, category]
                )
              }
              sx={TOUCH}
            />
          ))}
        </Stack>
      )}

      {visible.length === 0 ? (
        <EmptyState
          title={
            products.length
              ? 'Keine passenden Produkte.'
              : 'Kein Sortiment verfügbar.'
          }
        />
      ) : (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: 'minmax(0, 1fr)',
              md: 'repeat(2, minmax(0, 1fr))',
              xl: 'repeat(3, minmax(0, 1fr))',
            },
            gap: 2,
          }}
        >
          {visible.map((product) => (
            <Paper
              key={product.id}
              component="article"
              variant="outlined"
              sx={{
                p: { xs: 2, sm: 2.5 },
                overflowWrap: 'anywhere',
                '& p': { my: 1.25, lineHeight: 1.5 },
                '& small': { display: 'block', color: 'text.secondary' },
              }}
            >
              <Typography variant="caption" color="text.secondary">
                {categoryLabel(product.category)}
              </Typography>
              <Typography component="h2" variant="h6">
                {product.name}
              </Typography>
              <Stack
                direction="row"
                sx={{
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 1,
                  mt: 0.75,
                }}
              >
                <Typography component="span" variant="body2" fontWeight={700}>
                  {product.priceText ?? 'Preis offen'}
                </Typography>
                {product.vegan !== null && (
                  <Chip
                    size="small"
                    variant="outlined"
                    label={product.vegan ? 'vegan' : 'nicht vegan'}
                  />
                )}
                {!product.available && (
                  <Chip
                    size="small"
                    variant="outlined"
                    color="warning"
                    label="nicht verfügbar"
                  />
                )}
              </Stack>
              <ProductInfoDetails product={product} />
            </Paper>
          ))}
        </Box>
      )}
    </PageLayout>
  )
}
