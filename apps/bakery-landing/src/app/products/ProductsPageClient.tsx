'use client'
import React from 'react'
import styles from '../../components/subpage.module.css'
import Hero from '../../components/Hero'
import Products from '../../components/home/products'
import { Product } from '../../types/product'

interface Props {
  initialProducts: Product[]
}

export default function ProductsPageClient({ initialProducts }: Props) {
  return (
    <div className={styles.page}>
      <Hero
        title="Unser"
        accent="Sortiment"
        current="Sortiment"
        image="croissants"
      />
      <Products
        items={initialProducts}
        showControls
        showCategoryFilter
        syncUrl
      />
    </div>
  )
}
