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

function Wheat() {
  return (
    <span className={styles.wheat} aria-hidden="true">
      <svg viewBox="0 0 124 40" fill="currentColor">
        <path d="M1 22Q77 22 107 17Q65 25 1 23ZM31 20Q16 18 9 5Q25 9 31 20M51 19Q35 16 28 3Q44 8 51 19M70 18Q54 15 47 2Q63 7 70 18M89 16Q73 14 66 1Q82 5 89 16M108 14Q92 12 85 0Q101 3 108 14M39 25Q25 38 10 39Q22 25 39 25M58 25Q45 37 31 39Q42 25 58 25M77 23Q66 36 51 38Q62 24 77 23M96 21Q86 34 71 36Q82 23 96 21M124 12Q112 22 96 18Q108 10 124 12" />
      </svg>
    </span>
  )
}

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
        <Wheat />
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
        <Wheat />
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
