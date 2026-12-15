import { Breadcrumbs } from '../Hero'
import Link from 'next/link'
import ArrowForward from '@mui/icons-material/ArrowForward'
import Leaf from '../icons/Leaf'
import { LEGAL } from '../../config/legal'
import type { Product } from '../../types/product'
import styles from './vegan.module.css'

export default function VeganSection({
  products,
  standalone = false,
}: {
  products: Product[]
  standalone?: boolean
}) {
  const Heading = standalone ? 'h1' : 'h2'
  return (
    <section id="vegan" aria-labelledby="vegan-title" className={styles.banner}>
      {standalone && <Breadcrumbs current="Vegan" />}
      <div className={styles.copy}>
        <span>
          <Leaf /> Rein pflanzlich
        </span>
        <Heading id="vegan-title">
          Vegane Backwaren{standalone && ' in Homburg-Kirrberg'}
        </Heading>
        {products.length ? (
          <>
            <p>
              Das grüne Blatt kennzeichnet Gebäck ohne tierische Zutaten. Dafür
              prüfen wir auch Füllungen und alles, was wir auf den Teig oder in
              die Backform streichen.
            </p>
            {!standalone && (
              <ul>
                {products.slice(0, 3).map((product) => (
                  <li key={product.id}>
                    <Link href={`/products/${product.id}`}>{product.name}</Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p>
            Welche Backwaren sind vegan? Aktuell ist online kein Artikel als
            vegan bestätigt. Fragen Sie uns gern nach den Zutaten und der
            heutigen Auswahl.
          </p>
        )}
        {standalone ? (
          <a className={styles.button} href={LEGAL.phoneHref}>
            In der Backstube nachfragen <ArrowForward />
          </a>
        ) : (
          <Link className={styles.button} href="/vegan">
            {products.length
              ? 'Alle veganen Backwaren'
              : 'Mehr zur veganen Auswahl'}{' '}
            <ArrowForward />
          </Link>
        )}
      </div>
    </section>
  )
}
