import Link from 'next/link'
import {
  Phone as PhoneIcon,
  Email as EmailIcon,
  LocationOn as LocationIcon,
  Directions as DirectionsIcon,
  WhatsApp as WhatsAppIcon,
  ArrowForward,
  ArrowOutward,
} from '@mui/icons-material'
import page from '../../components/subpage.module.css'
import styles from './contact.module.css'
import OpeningStatus from '../../components/home/hero/OpeningStatus'
import Hero from '../../components/Hero'
import { MapConsent } from '../../components/home/map/MapConsent'
import { MapErrorBoundary } from '../../components/home/map/MapErrorBoundary'
import DynamicMap from '../../components/home/map/DynamicMap'
import { LEGAL } from '../../config/legal'
import {
  getContactPageHours,
  getEarliestOpeningTime,
} from '../../utils/openingHours'
import { Metadata } from 'next'

export const metadata: Metadata = {
  alternates: { canonical: '/contact' },
  title: 'Kontakt - Bäckerei Heusser',
  description:
    'Kontaktieren Sie die Bäckerei Heusser. Adresse, Öffnungszeiten, Telefon und alle Informationen für Ihren Besuch.',
  keywords: 'Kontakt, Adresse, Öffnungszeiten, Telefon, Bäckerei, Standort',
}

const MAP_POSITION: [number, number] = [49.301429495245586, 7.369493502873482]

/**
 * Telefon, WhatsApp und E-Mail: die ganze Zeile ist der Link - ein
 * Tippziel von mindestens 44 px Höhe statt nur der Nummer selbst.
 */
const CONTACT_LINKS = [
  {
    label: 'Telefon',
    value: LEGAL.phone,
    href: LEGAL.phoneHref,
    icon: <PhoneIcon color="primary" />,
  },
  {
    label: 'Mobil / WhatsApp',
    value: LEGAL.mobile,
    href: LEGAL.mobileHref,
    icon: <WhatsAppIcon color="primary" />,
  },
  {
    label: 'E-Mail',
    value: LEGAL.email,
    href: `mailto:${LEGAL.email}`,
    icon: <EmailIcon color="primary" />,
  },
]

export default function ContactPage() {
  const { street, postalCode, city } = LEGAL.address
  const address = `${street}, ${postalCode} ${city}`
  return (
    <div className={page.page}>
      <Hero title="Kontakt" image="laden">
        <p>Wir freuen uns auf Ihren Besuch in Kirrberg.</p>
      </Hero>
      <div className={page.width}>
        <div className={`${styles.columns} ${page.block}`}>
          <div>
            <h2 className={page.heading}>So erreichen Sie uns</h2>
            <ul className={styles.links}>
              <li>
                <a href="#anfahrt">
                  <LocationIcon />
                  <span>
                    <strong>Adresse</strong>
                    {address}
                  </span>
                  <DirectionsIcon />
                </a>
              </li>
              {CONTACT_LINKS.map(({ label, value, href, icon }) => (
                <li key={label}>
                  <a href={href}>
                    {icon}
                    <span>
                      <strong>{label}</strong>
                      {value}
                    </span>
                    <ArrowOutward />
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className={page.heading}>Öffnungszeiten</h2>
            <OpeningStatus href="#wochenplan" />
            <table
              id="wochenplan"
              aria-label="Öffnungszeiten der Woche"
              className={styles.schedule}
            >
              <tbody>
                {getContactPageHours().map(({ day, hours }) => (
                  <tr key={day}>
                    <th scope="row">{day}</th>
                    <td>{hours}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={styles.note}>
              An Feiertagen können die Öffnungszeiten abweichen.
            </p>
          </div>
        </div>
        <div
          id="anfahrt"
          className={`${styles.columns} ${styles.directions} ${page.block}`}
        >
          <div>
            <p className={page.kicker}>Homburg-Kirrberg</p>
            <h2 className={page.heading}>So finden Sie uns</h2>
            <p>
              Unsere Bäckerei liegt im Herzen von Kirrberg. Schon ab{' '}
              {getEarliestOpeningTime()} Uhr haben wir frische Backwaren für Sie
              bereit.
            </p>
            <address>
              {street}
              <br />
              {postalCode} {city}
            </address>
            <a
              className={page.secondary}
              href={`https://maps.google.com/?q=${encodeURIComponent(address)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <DirectionsIcon />
              Route in Google Maps anzeigen
            </a>
          </div>
          <div className={styles.map}>
            <MapConsent height={400}>
              <MapErrorBoundary>
                <DynamicMap
                  position={MAP_POSITION}
                  name={LEGAL.companyName}
                  address={address}
                />
              </MapErrorBoundary>
            </MapConsent>
          </div>
        </div>
      </div>
      <div className={styles.order}>
        <div className={page.width}>
          <div>
            <h2 className={page.heading}>Vorbestellungen</h2>
            <p>
              Gerne nehmen wir Ihre Bestellungen telefonisch oder per WhatsApp
              entgegen.
            </p>
          </div>
          <Link className={page.button} href="/bestellen">
            Zur Bestellseite <ArrowForward />
          </Link>
        </div>
      </div>
    </div>
  )
}
