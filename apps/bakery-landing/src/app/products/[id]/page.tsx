import { AddToCartButton } from '../../../components/order/AddToCartButton'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import PhoneIcon from '@mui/icons-material/PhoneOutlined'
import AccessTime from '@mui/icons-material/AccessTime'
import Storefront from '@mui/icons-material/StorefrontOutlined'
import History from '@mui/icons-material/History'
import BakeryDining from '@mui/icons-material/BakeryDiningOutlined'
import ArrowForward from '@mui/icons-material/ArrowForward'
import { Breadcrumbs } from '../../../components/Hero'
import EnhancedProductCard from '../../../components/home/products/EnhancedProductCard'
import page from '../../../components/subpage.module.css'
import styles from './product.module.css'
import Leaf from '../../../components/icons/Leaf'
import GrainIcon from '@mui/icons-material/Grain'
import Image from 'next/image'
import {
  isListed,
  loadProducts,
  relatedProducts as pickRelatedProducts,
} from '../../../lib/products'
import { pageOpenGraph } from '../../../lib/seo/pageMetadata'
import RenderedImage from '../../../components/products/RenderedImage'
import { formatPrice } from '../../../utils/formatPrice'
import {
  getEarliestOpeningLabel,
  getCompactHoursSummary,
} from '../../../utils/openingHours'
import { Metadata } from 'next'
import { BRAND_FACTS } from '@bakery/shared/utils'
import { LEGAL, SITE_URL } from '../../../config/legal'

interface ProductPageProps {
  params: Promise<{
    id: string
  }>
}

export const dynamicParams = false

// Alle Produkte, auch die nicht angebotenen (available: false in hq): alte
// Links bleiben erreichbar, und der Deploy-Wächter erwartet genau eine Seite
// je hq-Datei. Die Seite sagt dann, dass es das Produkt derzeit nicht gibt.
export async function generateStaticParams() {
  const products = loadProducts()
  return products.map((product) => ({
    id: product.id.toString(),
  }))
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const products = loadProducts()
  const { id } = await params
  const product = products.find((item) => item.id.toString() === id)

  if (!product) {
    return {
      title: 'Produkt nicht gefunden - Bäckerei Heusser',
    }
  }

  const vegan = product.isVegan === true && isListed(product)
  const title = `${product.name}${vegan ? ' (vegan)' : ''} - Bäckerei Heusser`
  const baseUrl = SITE_URL
  // Social previews (og:image / twitter:image) don't support SVG – fall back
  // to the generic OG image for vector product illustrations.
  // The same goes for the images rendered from the 3D models: transparent
  // WebP, which link previews show on black or not at all.
  const productImage = product.renderedImage
    ? null
    : product.image || product.imageUrl
  const socialImage =
    productImage && !productImage.toLowerCase().endsWith('.svg')
      ? productImage
      : `${SITE_URL}/og-image.jpg`

  return {
    title,
    // Nicht angeboten: Seite bleibt für alte Links, aber nicht im Index.
    // `robots` der Seite ersetzt das aus layout.tsx ganz - damit fällt auch
    // dessen googleBot-`index` weg.
    ...(isListed(product) ? {} : { robots: { index: false, follow: true } }),
    description:
      product.description ||
      `${product.name} aus unserer Bäckerei. Frisch gebacken und von höchster Qualität. Täglich frisch in unserer traditionellen Handwerksbäckerei hergestellt.`,
    keywords: `${product.name}, ${product.category}, Backwaren, Bäckerei, Homburg, Kirrberg, frisch, handgemacht`,
    alternates: {
      canonical: `${baseUrl}/products/${product.id}`,
    },
    openGraph: pageOpenGraph({
      title,
      description:
        product.description ||
        `Frische ${product.name} aus unserer traditionellen Handwerksbäckerei`,
      url: `${baseUrl}/products/${product.id}`,
      images: [
        {
          url: socialImage,
          width: 1200,
          height: 630,
          alt: product.name,
        },
      ],
    }),
    twitter: {
      card: 'summary_large_image',
      title,
      description:
        product.description ||
        `Frische ${product.name} aus unserer traditionellen Handwerksbäckerei`,
      images: [socialImage],
    },
  }
}

export default async function ProductPage({ params }: ProductPageProps) {
  const products = loadProducts()
  const { id } = await params
  const product = products.find((item) => item.id.toString() === id)

  if (!product) {
    notFound()
  }

  // hq: available: false - die Seite bleibt, sagt es aber deutlich und zeigt
  // weder Preis noch Bestell-Knopf, dafür angebotene Alternativen.
  const listed = isListed(product)

  const imageSrc = product.image || product.imageUrl
  const related = pickRelatedProducts(products, product)
  const { address } = LEGAL

  return (
    <div className={page.page}>
      <div className={page.width}>
        <Breadcrumbs
          current={product.name}
          parent={{ label: 'Sortiment', href: '/products' }}
        />
        <article className={styles.product} aria-labelledby="product-name">
          <figure>
            <div className={styles.frame}>
              <div>
                {product.renderedImage ? (
                  <RenderedImage
                    image={product.renderedImage}
                    alt={product.name}
                    priority
                    sizes="(max-width: 900px) 100vw, 450px"
                  />
                ) : imageSrc ? (
                  <Image
                    fill
                    src={imageSrc}
                    alt={product.name}
                    priority
                    sizes="(max-width: 900px) 100vw, 50vw"
                    style={{ objectFit: 'contain' }}
                  />
                ) : (
                  <BakeryDining aria-hidden="true" />
                )}
              </div>
            </div>
            {product.renderedImage && (
              <figcaption>Digitale Darstellung – kein Foto</figcaption>
            )}
          </figure>
          <div className={styles.copy}>
            <div className={styles.labels}>
              <span className={page.kicker}>{product.category}</span>
              {listed && product.isVegan === true && (
                <Link href="/vegan">
                  <Leaf fontSize="small" /> Vegan
                </Link>
              )}
              {product.isGlutenFree && (
                <span>
                  <GrainIcon fontSize="small" /> Glutenfrei
                </span>
              )}
            </div>
            <h1 className={page.title} id="product-name">
              {product.name}
            </h1>
            {!listed && (
              <div role="alert" className={styles.notice}>
                <strong>Derzeit nicht im Sortiment</strong>
                <p>
                  Dieses Produkt bieten wir derzeit nicht an. Gerne beraten wir
                  Sie telefonisch zu Alternativen:{' '}
                  <a href={LEGAL.phoneHref}>{LEGAL.phone}</a>.
                </p>
                <Link className={page.link} href="/products">
                  Zum aktuellen Sortiment <ArrowForward />
                </Link>
              </div>
            )}
            {product.description && <p>{product.description}</p>}
            {listed && (
              <>
                <div className={styles.order}>
                  <p>
                    {formatPrice(product.price)}{' '}
                    {product.unit && <small>/ {product.unit}</small>}
                  </p>
                  {product.orderId && <AddToCartButton id={product.orderId} />}
                </div>
                <a className={page.link} href={LEGAL.phoneHref}>
                  <PhoneIcon />
                  Telefonisch bestellen
                </a>
                <p className={styles.hours}>
                  {LEGAL.phone} · {getCompactHoursSummary()}
                </p>
                <Link className={page.link} href="/contact">
                  {address.street}, {address.postalCode} {address.city}{' '}
                  <ArrowForward />
                </Link>
              </>
            )}
          </div>
        </article>
      </div>
      {listed && (
        <div className={styles.facts}>
          <div className={page.width}>
            <div>
              <AccessTime />
              <div>
                <strong>Frisch im Laden</strong>{' '}
                <span>{getEarliestOpeningLabel()} geöffnet</span>
              </div>
            </div>
            <div>
              <Storefront />
              <div>
                <strong>Familienbetrieb</strong>{' '}
                <span>In {BRAND_FACTS.generation}. Generation</span>
              </div>
            </div>
            <div>
              <BakeryDining />
              <div>
                <strong>Handwerksqualität</strong>{' '}
                <span>Traditionelle Herstellung</span>
              </div>
            </div>
            <div>
              <History />
              <div>
                <strong>Über 90 Jahre Erfahrung</strong>{' '}
                <span>Seit {BRAND_FACTS.foundedYear} in Familienbesitz</span>
              </div>
            </div>
          </div>
        </div>
      )}
      <div className={`${page.width} ${page.block}`}>
        <div className={styles.more}>
          {related.length > 0 && (
            <h2 className={page.heading}>
              {listed
                ? 'Ähnliche Produkte'
                : 'Alternativen aus unserem Sortiment'}
            </h2>
          )}
          <Link className={page.link} href="/products">
            Zurück zum Sortiment <ArrowForward />
          </Link>
        </div>
        {related.length > 0 && (
          <div className={`${page.productGrid} ${styles.grid}`}>
            {related.map((item) => (
              <EnhancedProductCard key={item.id} {...item} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
