import type { Metadata } from 'next'
import page from '../../components/subpage.module.css'
import ArrowForward from '@mui/icons-material/ArrowForward'
import Link from 'next/link'
import VeganSection from '../../components/home/VeganSection'
import EnhancedProductCard from '../../components/home/products/EnhancedProductCard'
import styles from '../../components/home/vegan.module.css'
import { SITE_URL } from '../../config/legal'
import { loadVeganProducts } from '../../lib/products'
import { pageOpenGraph } from '../../lib/seo/pageMetadata'

const title = 'Vegane Backwaren in Homburg-Kirrberg | Bäckerei Heusser'
const description =
  'Welche Backwaren sind vegan? Hier finden Sie die vegane Auswahl der Bäckerei Heusser in Homburg-Kirrberg und Hinweise zu Zutaten und Allergenen.'
const url = `${SITE_URL}/vegan`

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: url },
  openGraph: pageOpenGraph({ title, description, url }),
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: ['/og-image.jpg'],
  },
}

export default function VeganPage() {
  const products = loadVeganProducts()
  const list = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Vegane Backwaren',
    url,
    itemListElement: products.map(({ name, id }, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      url: `${SITE_URL}/products/${id}`,
    })),
  }
  return (
    <>
      <VeganSection products={products} standalone />
      <div className={styles.catalogue}>
        {products.length > 0 && (
          <>
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: JSON.stringify(list).replace(/</g, '\\u003c'),
              }}
            />
            <h2>Unsere vegane Auswahl</h2>
            <div className={`${page.productGrid} ${styles.grid}`}>
              {products.map((product) => (
                <EnhancedProductCard {...product} key={product.id} />
              ))}
            </div>
          </>
        )}
        <div className={styles.info}>
          <h2>Fragen zu Zutaten und Allergenen</h2>
          <p>
            Sie möchten wissen, was in Ihrem Lieblingsbrot steckt? Nennen Sie
            uns das Brot oder Gebäck an der Theke oder am Telefon. Wir
            beantworten Ihre Fragen vor der Bestellung.
          </p>
          <p>
            Die vegane Kennzeichnung bezieht sich auf die Zutaten. Sie gibt
            keine Auskunft über mögliche Spuren von Allergenen.
          </p>
          <Link className={page.link} href="/contact">
            Kontakt und Öffnungszeiten <ArrowForward />
          </Link>
        </div>
      </div>
    </>
  )
}
