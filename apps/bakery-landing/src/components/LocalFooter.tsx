import Wheat from './icons/Wheat'
import type { CSSProperties } from 'react'
import Link from 'next/link'
import ArrowUpward from '@mui/icons-material/ArrowUpward'
import PlaceOutlined from '@mui/icons-material/PlaceOutlined'
import PhoneOutlined from '@mui/icons-material/PhoneOutlined'
import SmartphoneOutlined from '@mui/icons-material/SmartphoneOutlined'
import MailOutline from '@mui/icons-material/MailOutline'
import { getFooterHours } from '../utils/openingHours'
import { LEGAL } from '../config/legal'
import BakerySeal from './BakerySeal'
import { HeusserLogo } from './icons'
import Socials from './Socials'
import styles from './footer.module.css'

export { WAPPEN_SRC as FOOTER_WAPPEN_SRC } from './BakerySeal'

/** Kontrast aller Textfarben zum Hintergrund wird in theme.spec.ts geprüft. */
export const FOOTER_COLORS = {
  background: '#291811',
  text: {
    strong: '#FFF7EB',
    regular: '#F1E3D0',
    muted: '#D5BFA6',
    gold: '#FFCE83',
  },
} as const

const NAVIGATION = [
  { label: 'Sortiment', path: '/products' },
  { label: 'Über uns', path: '/about' },
  { label: 'Vegane Backwaren', path: '/vegan' },
  { label: 'Neuigkeiten', path: '/news' },
  { label: 'Bestellen', path: '/bestellen' },
  { label: 'Kontakt', path: '/contact' },
]

export function LocalFooter() {
  const { street, postalCode, city } = LEGAL.address
  const { background, text } = FOOTER_COLORS
  return (
    <footer
      className={styles.footer}
      style={
        {
          backgroundColor: background,
          color: text.regular,
          '--strong': text.strong,
          '--muted': text.muted,
          '--gold': text.gold,
        } as CSSProperties
      }
    >
      <div className={styles.brand}>
        <Wheat className={styles.wheat} />
        <Link
          href="/"
          aria-label="Bäckerei Heusser – Bäckerhandwerk seit 1933, zur Startseite"
        >
          <span className={styles.stamp}>
            <BakerySeal />
          </span>
          <span className={styles.signature} aria-hidden="true">
            Bäckerei
            <HeusserLogo color="currentColor" />
          </span>
        </Link>
        <Wheat className={styles.wheat} />
      </div>
      <div className={styles.columns}>
        <div>
          <p>Öffnungszeiten</p>
          <dl className={styles.hours}>
            {getFooterHours().map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className={styles.contact}>
          <p>Kontakt</p>
          <Link href="/contact#anfahrt">
            <PlaceOutlined />
            <span>
              {street}
              <br />
              {postalCode} {city}
            </span>
          </Link>
          <a href={LEGAL.phoneHref} aria-label={`Tel: ${LEGAL.phone}`}>
            <PhoneOutlined />
            {LEGAL.phone}
          </a>
          <a href={LEGAL.mobileHref} aria-label={`Mobil: ${LEGAL.mobile}`}>
            <SmartphoneOutlined />
            {LEGAL.mobile}
          </a>
          <a href={`mailto:${LEGAL.email}`}>
            <MailOutline />
            {LEGAL.email}
          </a>
        </div>
        <nav aria-label="Fußnavigation">
          <p>Entdecken</p>
          <ul className={styles.links}>
            {NAVIGATION.map(({ path, label }) => (
              <li key={path}>
                <Link href={path}>{label}</Link>
              </li>
            ))}
          </ul>
          <div className={styles.social}>
            <Socials />
          </div>
        </nav>
      </div>
      <div className={styles.bottom}>
        <span>&copy; {new Date().getFullYear()} Bäckerei Heusser</span>
        <Link href="/imprint">Impressum</Link>
        <Link href="/datenschutz">Datenschutz</Link>
        <a className={styles.top} href="#inhalt" aria-label="Zum Seitenanfang">
          <ArrowUpward />
        </a>
      </div>
    </footer>
  )
}
