import Image from 'next/image'
import ViewInArOutlined from '@mui/icons-material/ViewInArOutlined'
import styles from './home.module.css'

// Eigene statische App im Export, deshalb ein normaler Link ohne Next-Router.
export const DIGITALE_BAECKEREI_PFAD = '/digitale-baeckerei/'

export default function DigitaleBaeckereiTeaser() {
  return (
    <section className={styles.tour} aria-labelledby="tour-heading">
      <Image
        src="/assets/images/optimized/bakery/artisan-croissants-original.webp"
        alt="Blick über die Verkaufstheke der Bäckerei"
        width="1536"
        height="1152"
        loading="lazy"
        decoding="async"
      />
      <div>
        <p className={styles.eyebrow}>Für Sie vor Ort</p>
        <h2 id="tour-heading">Ein Blick in unsere Bäckerei</h2>
        <p>
          Gleich neben der Backstube finden Sie unseren kleinen Tante-Emma-Laden
          mit frischen Backwaren und regionalen Spezialitäten. Schauen Sie sich
          vom Brotregal bis zur Kuchentheke um.
        </p>
        <a href={DIGITALE_BAECKEREI_PFAD}>
          <ViewInArOutlined /> Digitale Bäckerei öffnen
        </a>
      </div>
    </section>
  )
}
