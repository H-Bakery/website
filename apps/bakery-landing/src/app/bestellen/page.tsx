import Link from 'next/link'
import ArrowForward from '@mui/icons-material/ArrowForward'
import PhoneOutlined from '@mui/icons-material/PhoneOutlined'
import WhatsApp from '@mui/icons-material/WhatsApp'
import Hero from '../../components/Hero'
import { OpenCartButton } from '../../components/order/OpenCartButton'
import { createPhoneLink, contactConfig } from '../../config/contact'
import { getCompactHoursSummary } from '../../utils/openingHours'
import page from '../../components/subpage.module.css'
import styles from './order.module.css'

export default function BestellenPage() {
  return (
    <div className={page.page}>
      <Hero title="Bestellen" image="brezeln" />
      <div className={`${page.width} ${page.block}`}>
        <div className={styles.top}>
          <div>
            <p className={page.kicker}>Abholung im Laden</p>
            <h2 className={page.heading}>Per WhatsApp vorbestellen</h2>
          </div>
          <div className={page.actions}>
            <Link href="/products" className={page.button}>
              Zum Sortiment <ArrowForward />
            </Link>
            <OpenCartButton />
          </div>
        </div>
        <ol className={styles.steps}>
          <li>
            <h3>Backwaren auswählen</h3>
            <p>
              Legen Sie Ihre Auswahl in den Korb. Dort können Sie Mengen ändern
              und Wünsche zu einzelnen Artikeln ergänzen.
            </p>
          </li>
          <li>
            <h3>Abholung planen</h3>
            <p>
              Wählen Sie einen freien Tag und die Uhrzeit für Ihre Abholung.
              Bezahlt wird vor Ort.
            </p>
          </li>
          <li>
            <h3>Nachricht senden</h3>
            <p>
              Geben Sie Ihren Namen ein, prüfen Sie die Nachricht und senden Sie
              sie selbst in WhatsApp ab.
            </p>
          </li>
        </ol>
        <p className={styles.notice}>
          <WhatsApp />
          Wir bestätigen Ihre Vorbestellung per WhatsApp. Erst dann ist sie
          fest.
        </p>
        <div className={styles.phone}>
          <div>
            <h2 className={page.heading}>Lieber anrufen?</h2>
            <p>Telefonisch erreichen Sie uns {getCompactHoursSummary()}.</p>
          </div>
          <a className={page.secondary} href={createPhoneLink()}>
            <PhoneOutlined />
            Jetzt anrufen · {contactConfig.store.phone}
          </a>
        </div>
      </div>
    </div>
  )
}
