import Image from 'next/image'
import BakeryDining from '@mui/icons-material/BakeryDiningOutlined'
import type { Product } from '../../types/product'
import CategoryArt, { categoryArtFor } from './CategoryArt'
import RenderedImage from './RenderedImage'
import styles from './visual.module.css'

export function productCaption(product: Product) {
  if (product.renderedImage) return 'Digitale Darstellung – kein Foto'
  if ((product.imageUrl || product.image)?.endsWith('.svg')) return 'Symbolbild'
  return null
}

/** Gleiche Motive im Sortiment, auf der Produktseite und in der Großansicht. */
export default function ProductVisual({
  product,
  size = 'card',
}: {
  product: Product
  size?: 'card' | 'detail' | 'zoom'
}) {
  const src = product.imageUrl || product.image
  const art = categoryArtFor(src, product.category)
  const card = size === 'card'
  const sizes = card
    ? '200px'
    : size === 'detail'
    ? '(max-width: 899px) 202px, 354px'
    : '90vw'
  return (
    <div
      className={styles.visual}
      data-size={size}
      data-illustration={!!productCaption(product)}
    >
      {product.renderedImage ? (
        <RenderedImage
          image={product.renderedImage}
          alt={product.name}
          priority={!card}
          sizes={sizes}
        />
      ) : art ? (
        <div className={styles.drawing}>
          <CategoryArt label={art} />
        </div>
      ) : src ? (
        <Image
          fill
          src={src}
          alt={card ? `Bild von ${product.name}` : product.name}
          priority={size === 'detail'}
          loading={card ? 'lazy' : undefined}
          sizes={card ? '(max-width: 740px) 50vw, 33vw' : '90vw'}
          style={{
            objectFit: card && !src.endsWith('.svg') ? 'cover' : 'contain',
          }}
        />
      ) : (
        <BakeryDining aria-hidden="true" />
      )}
    </div>
  )
}
