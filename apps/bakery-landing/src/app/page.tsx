import React from 'react'
import { Box } from '@mui/material'
import VeganSection from '../components/home/VeganSection'

// Import components
import EnhancedHero from '../components/home/hero/EnhancedHero'
import QuickInfoBar from '../components/home/QuickInfoBar'
import FeaturedProducts from '../components/home/FeaturedProducts'
import DigitaleBaeckereiTeaser from '../components/home/DigitaleBaeckereiTeaser'
import Brotplan from '../components/home/wochenanfebote'
import EnhancedTestimonial from '../components/home/testimonial/EnhancedTestimonial'
import MapComponent from '../components/home/map'
import { loadListedProducts, loadVeganProducts } from '../lib/products'
import { pageOpenGraph } from '../lib/seo/pageMetadata'
import { Metadata } from 'next'
import { SITE_URL } from '../config/legal'

const title = 'Bäckerei Heusser in Homburg-Kirrberg | Seit 1933'
const description =
  'Brot, Brötchen und Feingebäck aus der Bäckerei Heusser in Homburg-Kirrberg. Entdecken Sie unseren Brotplan, Öffnungszeiten und Infos zu veganen Backwaren.'

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/' },
  openGraph: pageOpenGraph({ url: SITE_URL, title, description }),
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: ['/og-image.jpg'],
  },
}

const FEATURED_CATEGORIES = [
  'Brot',
  'Baguette',
  'Brötchen',
  'Teilchen',
  'Snacks',
  'Kuchen',
  'Torten',
]

export default function HomePage() {
  const listedProducts = loadListedProducts()

  // Pick 1 offered product per category + 1 extra
  const featured: typeof listedProducts = []
  for (const cat of FEATURED_CATEGORIES) {
    const product = listedProducts.find(
      (p) => p.category === cat && !featured.includes(p)
    )
    if (product) featured.push(product)
  }
  // Add 1 extra product not yet picked
  const extra = listedProducts.find((p) => !featured.includes(p))
  if (extra) featured.push(extra)

  return (
    <>
      <EnhancedHero />

      <QuickInfoBar />

      <FeaturedProducts products={featured} />

      <VeganSection products={loadVeganProducts(listedProducts)} />
      <Brotplan />
      <DigitaleBaeckereiTeaser />
      <EnhancedTestimonial />

      <Box id="map-section">
        <MapComponent />
      </Box>
    </>
  )
}
