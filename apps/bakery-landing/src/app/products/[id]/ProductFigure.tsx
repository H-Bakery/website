'use client'

import { useState } from 'react'
import { Dialog } from '@mui/material'
import page from '../../../components/subpage.module.css'
import Close from '@mui/icons-material/Close'
import ZoomIn from '@mui/icons-material/ZoomIn'
import BakerySeal from '../../../components/BakerySeal'
import ProductVisual, {
  productCaption,
} from '../../../components/products/ProductVisual'
import type { Product } from '../../../types/product'
import styles from './product.module.css'

export default function ProductFigure({ product }: { product: Product }) {
  const [open, setOpen] = useState(false)
  const caption = productCaption(product)
  const src = product.imageUrl || product.image
  const zoomable = product.renderedImage || (src && !src.endsWith('.svg'))
  return (
    <figure>
      <div className={styles.frame}>
        <ProductVisual product={product} size="detail" />
        <span className={styles.stamp}>
          <BakerySeal eager />
        </span>
        {zoomable && (
          <button
            type="button"
            className={styles.zoom}
            aria-haspopup="dialog"
            aria-label="Produktbild vergrößern"
            onClick={() => setOpen(true)}
          >
            <span>
              <ZoomIn />
            </span>
          </button>
        )}
      </div>
      {caption && <figcaption>{caption}</figcaption>}
      {zoomable && (
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          aria-labelledby="product-zoom-title"
          PaperProps={{ 'aria-modal': true }}
          maxWidth={false}
          sx={{
            zIndex: 10010,
            '& .MuiDialog-paper': {
              background: 'var(--bakery-paper)',
              m: 1,
              borderRadius: '22px',
              maxHeight: '96dvh',
              maxWidth: '96vw',
            },
          }}
        >
          <div className={styles.lightbox}>
            <div>
              <strong id="product-zoom-title">
                <span className={page.visuallyHidden}>Großansicht von </span>
                {product.name}
              </strong>
              <button
                type="button"
                aria-label="Großansicht schließen"
                onClick={() => setOpen(false)}
              >
                <Close />
              </button>
            </div>
            <ProductVisual product={product} size="zoom" />
            {caption && <p>{caption}</p>}
          </div>
        </Dialog>
      )}
    </figure>
  )
}
