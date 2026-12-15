import Link from 'next/link'
import ArrowForward from '@mui/icons-material/ArrowForward'
import Wheat from '../../icons/Wheat'
import { ANGEBOTE, BROTPLAN_GUELTIG_AB } from './offers'
import styles from '../home.module.css'

export default function Brotplan({ compact = false }: { compact?: boolean }) {
  return (
    <section
      className={compact ? `${styles.plan} ${styles.compact}` : styles.plan}
      id="brotplan"
      aria-labelledby="plan-heading"
    >
      <div className={styles.intro}>
        <div className={styles.validFrom}>
          <Wheat className={styles.wheat} />
          Gültig ab dem {BROTPLAN_GUELTIG_AB}
        </div>
        <h2 id="plan-heading">Unser Brotplan</h2>
        <p>
          Wählen Sie einen Backtag, um mehr über die Brote zu erfahren. Die
          Auswahl kann variieren.
        </p>
      </div>
      <div className={styles.days}>
        {ANGEBOTE.map(({ name, date, specialOffers }) => (
          <details key={name}>
            <summary>
              <strong>
                <span>{name}</span>
                <i aria-hidden="true">{date}</i>
              </strong>
              <span className={styles.breads}>
                {specialOffers.map((offer) => (
                  <span key={offer.name}>{offer.name}</span>
                ))}
              </span>
            </summary>
            <div className={styles.descriptions}>
              {specialOffers.map((offer) => (
                <p key={offer.name}>
                  <b>{offer.name}</b> {offer.description}
                </p>
              ))}
            </div>
          </details>
        ))}
      </div>
      <Link href="/bestellen">
        Brot vorbestellen <ArrowForward />
      </Link>
    </section>
  )
}
