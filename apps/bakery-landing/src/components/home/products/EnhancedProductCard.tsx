'use client'
import React from 'react'
import Link from 'next/link'
import {
  Box,
  Chip,
  Typography,
  Card,
  CardContent,
  CardActionArea,
  CardMedia,
} from '@mui/material'
import Leaf from '../../icons/Leaf'
import Image from 'next/image'

import { formatPrice } from '../../../utils/formatPrice'
import { Product } from '../../../types/product'
import RenderedImage from '../../products/RenderedImage'
import { AddToCartButton } from '../../order/AddToCartButton'

const EnhancedProductCard: React.FC<Product> = (product) => {
  const imageSrc = product.imageUrl || product.image

  return (
    <Card elevation={0} sx={styles.card}>
      <CardActionArea
        component={Link}
        href={`/products/${product.id}`}
        sx={styles.actionArea}
      >
        <CardMedia component="div" sx={styles.imageContainer}>
          {product.isVegan === true && (
            <Box
              component="span"
              sx={{
                position: 'absolute',
                left: 12,
                top: 12,
                zIndex: 1,
                pointerEvents: 'none',
                color: 'var(--bakery-leaf)',
                backgroundColor: '#e5eedc',
                font: '600 14px var(--bakery-sans)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.5,
                px: 1.5,
                py: 0.75,
                [compact]: {
                  left: 6,
                  top: 6,
                  fontSize: '0.8rem',
                  px: 1,
                  py: 0.4,
                  '& svg': { fontSize: 16 },
                },
                borderRadius: 999,
              }}
            >
              <Leaf fontSize="small" /> Vegan
            </Box>
          )}
          <Box sx={styles.imageWrapper}>
            {product.renderedImage ? (
              <RenderedImage
                image={product.renderedImage}
                alt={product.name}
                sizes="200px"
              />
            ) : imageSrc ? (
              <Image
                fill
                src={imageSrc}
                alt={`Bild von ${product.name}`}
                loading="lazy"
                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                style={{
                  objectFit: imageSrc.endsWith('.svg') ? 'contain' : 'cover',
                  padding: imageSrc.endsWith('.svg')
                    ? 'var(--image-padding, 22px)'
                    : 0,
                }}
              />
            ) : null}
          </Box>

          {/* Hover-Hinweis: die ganze Karte führt zur Produktseite. Nur
              Dekoration - der Link heißt weiter wie das Produkt. */}

          <Box data-preview="" sx={styles.hoverOverlay} aria-hidden="true">
            <Typography variant="body2" component="span" sx={styles.hoverLabel}>
              Ansehen
            </Typography>
          </Box>
        </CardMedia>

        <CardContent sx={styles.content}>
          {/* Product Name */}
          <Typography variant="inherit" component="h3" sx={styles.name}>
            {product.name}
          </Typography>

          {/* Description */}
          {product.description && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={styles.description}
            >
              {product.description}
            </Typography>
          )}

          {/* Footer */}
          <Box sx={styles.footer}>
            <Chip
              size="small"
              label={product.category}
              sx={styles.categoryChip}
            />
            <Typography variant="inherit" component="p" sx={styles.price}>
              {formatPrice(product.price)}
            </Typography>
          </Box>
        </CardContent>
      </CardActionArea>
      {product.available !== false && product.orderId && (
        <Box sx={{ px: 2, pb: 2, [compact]: { px: 1, pb: 1.25 } }}>
          <AddToCartButton id={product.orderId} />
        </Box>
      )}
    </Card>
  )
}

// Entscheidend ist der Platz in der einzelnen Karte, auch im Karussell.
const compact = '@container (max-width: 244px)'

const styles = {
  card: {
    containerType: 'inline-size',
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    position: 'relative',
    overflow: 'hidden',
    border: '1px solid #e8dccb',
    boxShadow: 'none',
    borderRadius: '16px',
    '& .MuiButton-root': {
      fontFamily: 'var(--bakery-sans)',
      fontSize: '1rem',
      width: '100%',
      borderRadius: 999,
    },
    '& [role="group"]': { justifyContent: 'center' },
    [compact]: {
      '& .MuiButton-root': {
        fontSize: '.93rem',
        px: 0.5,
        borderColor: '#9e785f',
      },
      '& [role="group"]': { gap: 0.5 },
    },
    '@media (hover: hover) and (pointer: fine) and (min-width: 900px)': {
      '& .MuiCardActionArea-root:hover [data-preview]': { opacity: 1 },
    },
    transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
    '@media (hover: hover) and (prefers-reduced-motion: no-preference)': {
      '&:hover': {
        transform: 'translateY(-5px)',
        boxShadow: '0 12px 28px rgba(107, 68, 35, 0.15)', // Warm brown shadow
        '& .MuiCardMedia-root img': {
          transform: 'scale(1.05)',
        },
      },
    },
  },
  actionArea: {
    flexGrow: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'stretch',
    '&::after': { display: 'none' },
    '&:focus-visible': { outlineOffset: '-4px' },
  },
  imageContainer: {
    position: 'relative',
    height: 200,
    [compact]: { height: 144, '--image-padding': '12px' },
    overflow: 'hidden',
    background: 'radial-gradient(ellipse at 60% 35%,#fffdf9, #f3e7d4 90%)',
  },
  imageWrapper: {
    position: 'relative', // Bezugsrahmen für das `fill`-Bild
    width: '100%',
    height: '100%',
    '& img': {
      transition: 'transform 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
    },
  },
  hoverOverlay: {
    opacity: 0,
    transition: 'opacity 0.2s ease-out',
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    // Leichter, warmer Schleier: das Produkt bleibt erkennbar.
    backgroundColor: 'rgba(59, 43, 40, 0.18)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  },
  hoverLabel: {
    bgcolor: 'primary.main',
    color: 'primary.contrastText',
    fontWeight: 'bold',
    px: 2,
    py: 0.5,
    borderRadius: 999,
    boxShadow: 2,
  },
  content: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    p: 2.5,
    [compact]: { p: 1.25 },
  },
  name: {
    [compact]: {
      fontSize: '1.075rem',
      lineHeight: 1.2,
      display: 'block',
      hyphens: 'auto',
    },
    fontWeight: 700,
    fontFamily: 'var(--bakery-display)',
    fontSize: '1.35rem',
    overflowWrap: 'anywhere',
    lineHeight: 1.3,
    mb: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
  },
  description: {
    [compact]: { display: 'none' },
    fontFamily: 'var(--bakery-sans)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    fontSize: '1rem',
    mb: 1.5,
  },
  footer: {
    [compact]: { gap: 0.5 },
    display: 'flex',
    justifyContent: 'space-between',
    gap: 1,
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 'auto',
  },
  categoryChip: {
    fontFamily: 'var(--bakery-sans)',
    [compact]: { '& .MuiChip-label': { px: 0.75 } },
    backgroundColor: 'action.hover',
    color: 'primary.main', // Warm brown text
    fontWeight: 'medium',
    fontSize: '0.75rem',
  },
  price: {
    [compact]: { fontSize: '1rem' },
    fontFamily: 'var(--bakery-sans)',
    fontSize: '1.1rem',
    fontWeight: 'bold',
    color: 'primary.main', // Warm brown price
  },
}

export default EnhancedProductCard
