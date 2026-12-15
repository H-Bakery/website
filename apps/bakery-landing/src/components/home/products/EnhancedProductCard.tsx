'use client'
import React from 'react'
import Link from 'next/link'
import { Chip, Card } from '@mui/material'
import ArrowOutward from '@mui/icons-material/ArrowOutward'
import Leaf from '../../icons/Leaf'
import { formatPrice } from '../../../utils/formatPrice'
import { Product } from '../../../types/product'
import ProductVisual from '../../products/ProductVisual'
import { AddToCartButton } from '../../order/AddToCartButton'
import styles from './card.module.css'

const EnhancedProductCard: React.FC<Product> = (product) => {
  const description = product.shortDescription || product.description
  return (
    <Card elevation={0} className={styles.card}>
      <Link href={`/products/${product.id}`} className={styles.details}>
        <div className={styles.image}>
          <ProductVisual product={product} />
          {product.isVegan === true && (
            <span className={styles.vegan}>
              <Leaf fontSize="small" /> Vegan
            </span>
          )}
          <span className={styles.hint} aria-hidden="true" data-preview="">
            Ansehen <ArrowOutward fontSize="small" />
          </span>
        </div>
        <div className={styles.copy}>
          <div className={styles.meta}>
            <Chip
              size="small"
              label={product.category}
              sx={{
                background: 'none',
                color: 'inherit',
                font: 'inherit',
                letterSpacing: 'inherit',
                '& .MuiChip-label': { padding: 0 },
              }}
            />
            <span>{formatPrice(product.price)}</span>
          </div>
          <h3>{product.name}</h3>
          {description && <p>{description}</p>}
        </div>
      </Link>
      {product.available !== false && product.orderId && (
        <div className={styles.action}>
          <AddToCartButton id={product.orderId} />
        </div>
      )}
    </Card>
  )
}

export default EnhancedProductCard
