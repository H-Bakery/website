import Image from 'next/image'
import Instagram from '@mui/icons-material/Instagram'
import ArrowOutward from '@mui/icons-material/ArrowOutward'
import { LEGAL } from '../../config/legal'
import page from '../subpage.module.css'
import styles from './instagram.module.css'

const profile = LEGAL.social.instagram
const handle = new URL(profile).pathname.split('/')[1]

// Eigene Aufnahmen von Brotregal, Ladentheke und Torte. Kein externer Feed.
const photos = ['fresh-bread-hero', 'traditional-pretzels', 'homemade-cakes']

export default function InstagramSection({
  compact = false,
}: {
  compact?: boolean
}) {
  return (
    <section
      id="instagram"
      aria-labelledby="instagram-title"
      className={compact ? styles.strip : styles.feature}
    >
      <a
        className={styles.profile}
        href={profile}
        target="_blank"
        rel="noopener noreferrer"
        aria-labelledby="instagram-title instagram-handle instagram-action"
      >
        <div className={styles.copy}>
          <span className={styles.handle} id="instagram-handle">
            <Instagram /> @{handle}
          </span>
          <h2 id="instagram-title">
            Heusser auf <em>Instagram</em>
          </h2>
          {!compact && (
            <p>
              Schauen Sie hinter die Theke und entdecken Sie, was wir in
              Kirrberg backen.
            </p>
          )}
          <span className={styles.action} id="instagram-action">
            <span className={compact ? page.visuallyHidden : undefined}>
              Profil ansehen
            </span>
            <span className={page.visuallyHidden}> (öffnet in neuem Tab)</span>
            <ArrowOutward />
          </span>
        </div>
        <div className={styles.photos} aria-hidden="true">
          {photos.map((name) => (
            <span className={styles.print} key={name}>
              <Image
                src={`/assets/images/optimized/bakery/${name}-small.webp`}
                alt=""
                fill
                sizes={compact ? '100px' : '(max-width: 760px) 30vw, 230px'}
                loading={compact ? 'lazy' : 'eager'}
              />
            </span>
          ))}
          {!compact && (
            <svg
              viewBox="0 0 84 78"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
              strokeLinecap="round"
            >
              <path
                fill="#71341d"
                d="M37 69C18 51 3 26 12 16Q24 5 38 32C46 6 68 2 72 16C78 32 52 54 35 70"
              />
              <path d="M60 49l16-9M62 58l12 1" />
            </svg>
          )}
        </div>
      </a>
    </section>
  )
}
