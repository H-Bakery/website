'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import ArrowForward from '@mui/icons-material/ArrowForward'
import ArrowBack from '@mui/icons-material/ArrowBack'
import Leaf from '../../icons/Leaf'
import { getOpenStatus, type OpenStatus } from '../../../utils/openingHours'
import styles from './hero.module.css'

const scenes = [
  { file: 'brot', alt: 'Runder Brotlaib mit Ährenmuster in der Kruste' },
  { file: 'croissants', alt: 'Goldbraune Croissants auf einem Holztisch' },
  { file: 'brezeln', alt: 'Drei Laugenbrezeln mit grobem Salz' },
]

/** Non-breaking space before the dash: a wrapped badge never starts a line with it. */
const DASH = '\u00a0— '

/**
 * Badge text per state: open, opens later today, closed for the rest of the
 * day, Ruhetag, Feiertag. 'Heute geschlossen' alone reads as a Ruhetag, so
 * after closing time the badge says 'Jetzt geschlossen' and names the next
 * opening instead. On a holiday it stays neutral: holiday hours are not
 * configured, so it neither claims "geöffnet" nor "geschlossen".
 */
function getStatusLabel(status: OpenStatus): string {
  switch (status.kind) {
    case 'open':
      return `Jetzt geöffnet${DASH}${status.todayHours}`
    case 'opens-later':
      return `Öffnet um ${status.opens} Uhr`
    case 'feiertag': {
      // the name stays on one line when the badge wraps ('1. Weihnachtstag')
      const name = status.name.replace(/ /g, '\u00a0')
      return `Heute Feiertag (${name})${DASH}Öffnungszeiten bitte telefonisch erfragen`
    }
  }
  const prefix =
    status.kind === 'ruhetag' ? 'Heute Ruhetag' : 'Jetzt geschlossen'
  if (!status.next) {
    return prefix
  }
  return `${prefix}${DASH}öffnet ${status.next.day} ${status.next.time} Uhr`
}

export default function EnhancedHero() {
  const [active, setActive] = useState(0)
  const [status, setStatus] = useState<OpenStatus | null>(null)

  useEffect(() => {
    const update = () => setStatus(getOpenStatus())
    update()
    const timer = window.setInterval(update, 60000)
    return () => window.clearInterval(timer)
  }, [])

  const step = (delta: number) => {
    setActive((index) => (index + delta + scenes.length) % scenes.length)
  }

  return (
    <div className={styles.hero}>
      <div className={styles.backdrop}>
        {scenes.map(({ file, alt }, i) => (
          <Image
            key={file}
            src={`/assets/images/bakery/${file}.webp`}
            alt={alt}
            aria-hidden={active !== i}
            loading="eager"
            fetchPriority={i === 0 ? 'high' : 'low'}
            width="1774"
            height="887"
          />
        ))}
      </div>
      <div className={styles.content}>
        <div className={styles.kicker}>
          <svg
            width="40"
            height="24"
            viewBox="0 0 40 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M0 19Q20 14 33 8Q16 17 1 21ZM11 15Q4 14 2 7Q10 9 11 15M18 13Q11 12 9 5Q17 7 18 13M25 10Q18 9 16 2Q24 4 25 10M13 18Q10 25 4 23Q8 18 13 18M21 15Q18 23 12 22Q16 16 21 15M29 12Q26 20 20 19Q24 13 29 12M26 10Q31 2 40 3Q36 9 26 10" />
          </svg>
          Homburg-Kirrberg · Seit 1933
        </div>
        <h1>
          Bäckerei <em>Heusser</em>
        </h1>
        <p>Täglich frisch aus der Backstube.</p>
        <div className={styles.actions}>
          <Link href="/products">
            Sortiment entdecken <ArrowForward />
          </Link>
          <a href="#vegan">
            <Leaf /> Vegan
          </a>
        </div>
        <a
          className={styles.hours}
          data-status={status?.kind}
          href="#location-hours"
        >
          {status ? getStatusLabel(status) : 'Öffnungszeiten ansehen'}
        </a>
      </div>
      <div
        className={styles.controls}
        role="group"
        aria-label="Bilder aus dem Bäckerhandwerk"
      >
        <span aria-live="polite" aria-atomic="true">
          <span className={styles.srOnly}>{scenes[active].alt}, Bild </span>0
          {active + 1}
          <span className={styles.line} aria-hidden="true">
            <span style={{ transform: `translateX(${active * 100}%)` }} />
          </span>
          <span className={styles.srOnly}> von </span>0{scenes.length}
        </span>
        <button
          type="button"
          aria-label="Vorheriges Bild"
          onClick={() => step(-1)}
        >
          <ArrowBack />
        </button>
        <button
          type="button"
          aria-label="Nächstes Bild"
          onClick={() => step(1)}
        >
          <ArrowForward />
        </button>
      </div>
    </div>
  )
}
