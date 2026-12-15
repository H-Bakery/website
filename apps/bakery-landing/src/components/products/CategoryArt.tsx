import styles from './category.module.css'

// Die Reihenfolge entspricht den zwei Reihen der Aquarelltafel.
export const ALL_CATEGORIES = 'Alle'
export const CATEGORIES = [
  ALL_CATEGORIES,
  'Brot',
  'Baguette',
  'Brötchen',
  'Teilchen',
  'Snacks',
  'Kuchen',
  'Torten',
]

// Nur die allgemeinen Platzhalter erhalten die Illustration. Eigene
// Produktgrafiken, Fotos und gerenderte Bilder bleiben unverändert.
const placeholders: Record<string, string> = {
  'brot-rund': 'Brot',
  baguette: 'Baguette',
  broetchen: 'Brötchen',
  croissant: 'Teilchen',
  brezel: 'Snacks',
  kuchen: 'Kuchen',
}

export function categoryArtFor(src?: string | null, category?: string) {
  const match = src?.match(/^\/assets\/images\/products\/([a-z-]+)\.svg$/)
  if (!match) return
  const label = placeholders[match[1]]
  return label === 'Kuchen' && category === 'Torten' ? category : label
}

export default function CategoryArt({ label }: { label: string }) {
  const index = CATEGORIES.indexOf(label)
  return (
    <span
      aria-hidden="true"
      className={styles.art}
      style={{
        backgroundPosition: `${((index % 4) * 100) / 3}% ${
          index >= 4 ? 100 : 0
        }%`,
      }}
    />
  )
}
