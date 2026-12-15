import Link from 'next/link'
import ArrowForward from '@mui/icons-material/ArrowForward'
import { ANGEBOTE, BROTPLAN_GUELTIG_AB } from './offers'
import styles from '../home.module.css'

export default function Brotplan() {
  return (
    <section
      className={styles.plan}
      id="brotplan"
      aria-labelledby="plan-heading"
    >
      <div>
        <h2 id="plan-heading">Unser Brotplan</h2>
        <p>
          Wann kommt Ihr Lieblingsbrot aus dem Ofen? Wählen Sie einen Backtag
          für die Details.
        </p>
        <p>Gültig ab dem {BROTPLAN_GUELTIG_AB}. Die Auswahl kann variieren.</p>
        <Link href="/bestellen">
          Brot vorbestellen <ArrowForward />
        </Link>
      </div>
      <div>
        {ANGEBOTE.map(({ name, specialOffers }) => (
          <details key={name}>
            <summary>
              <strong>{name}</strong>
              <span>
                {specialOffers.map((offer) => offer.name).join(' · ')}
              </span>
            </summary>
            {specialOffers.map((offer) => (
              <p key={offer.name}>
                <b>{offer.name}</b> {offer.description}
              </p>
            ))}
          </details>
        ))}
      </div>
    </section>
  )
}
