import DirectionsIcon from '@mui/icons-material/Directions'
import PhoneIcon from '@mui/icons-material/Phone'
import { ZEITEN } from './zeiten'
import DynamicMap from './DynamicMap'
import { MapErrorBoundary } from './MapErrorBoundary'
import { MapConsent } from './MapConsent'
import { LEGAL } from '../../../config/legal'
import page from '../../subpage.module.css'
import styles from './visit.module.css'

export default function Map() {
  const { street, postalCode, city } = LEGAL.address
  const position: [number, number] = [49.301429495245586, 7.369493502873482]
  const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${position[0]},${position[1]}&travelmode=driving`

  return (
    <section
      className={`${page.page} ${styles.section}`}
      id="location-hours"
      aria-labelledby="visit-heading"
    >
      <div className={`${styles.visit} ${page.width} ${page.block}`}>
        <div>
          <p className={page.kicker}>Homburg-Kirrberg</p>
          <h2 className={page.heading} id="visit-heading">
            Besuchen Sie uns
          </h2>
          <address>
            <span>{street}</span>, {postalCode} {city}
          </address>
          <table>
            <caption>Öffnungszeiten</caption>
            <tbody>
              {ZEITEN.map(({ label, value }) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={styles.note}>
            An Feiertagen können die Öffnungszeiten abweichen.
          </p>
          <div className={page.actions}>
            <a
              className={page.button}
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <DirectionsIcon />
              Route planen
            </a>
            <a
              className={page.link}
              href={LEGAL.phoneHref}
              aria-label={`Anrufen: ${LEGAL.phone}`}
            >
              <PhoneIcon />
              {LEGAL.phone}
            </a>
          </div>
        </div>
        <div className={styles.map}>
          <MapConsent height={{ xs: 300, md: '100%' }}>
            <MapErrorBoundary>
              <DynamicMap
                position={position}
                name={LEGAL.companyName}
                address={`${street}, ${postalCode} ${city}`}
              />
            </MapErrorBoundary>
          </MapConsent>
        </div>
      </div>
    </section>
  )
}
