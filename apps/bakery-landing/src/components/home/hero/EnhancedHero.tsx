'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import ArrowForward from '@mui/icons-material/ArrowForward'
import ArrowBack from '@mui/icons-material/ArrowBack'
import AccessTimeRounded from '@mui/icons-material/AccessTimeRounded'
import KeyboardArrowDownRounded from '@mui/icons-material/KeyboardArrowDownRounded'
import Leaf from '../../icons/Leaf'
import { getOpenStatus, type OpenStatus } from '../../../utils/openingHours'
import styles from './hero.module.css'

const scenes = [
  { file: 'brot', alt: 'Runder Brotlaib mit Ährenmuster in der Kruste' },
  { file: 'croissants', alt: 'Goldbraune Croissants auf einem Holztisch' },
  { file: 'brezeln', alt: 'Drei Laugenbrezeln mit grobem Salz' },
]

function getStatusLabel(status: OpenStatus | null) {
  switch (status?.kind) {
    case undefined:
      return { title: 'Öffnungszeiten ansehen' }
    case 'open':
      return { title: 'Jetzt geöffnet', detail: `Heute ${status.todayHours}` }
    case 'opens-later':
      return {
        title: 'Jetzt geschlossen',
        detail: `Öffnet heute um ${status.opens}\u00a0Uhr`,
      }
    case 'feiertag':
      // Für Feiertage sind keine Öffnungszeiten hinterlegt.
      return {
        title: `Heute Feiertag (${status.name})`,
        detail: 'Öffnungszeiten bitte telefonisch erfragen',
      }
    case 'ruhetag':
    case 'closed-for-today':
      return {
        title:
          status.kind === 'ruhetag' ? 'Heute Ruhetag' : 'Jetzt geschlossen',
        detail: status.next
          ? `Öffnet ${status.next.day} um ${status.next.time}\u00a0Uhr`
          : undefined,
      }
  }
}

function BakerySeal() {
  return (
    <Link
      className={styles.seal}
      href="/about"
      aria-label="Über uns – Familienbetrieb seit 1933"
    >
      <svg viewBox="0 0 200 200" fill="currentColor" aria-hidden="true">
        <defs>
          <path id="seal-top" d="M25 100a75 75 0 0 1 150 0" />
          <path id="seal-bottom" d="M13 100a87 87 0 0 0 174 0" />
        </defs>
        <circle cx="100" cy="100" r="94" fill="none" stroke="currentColor" />
        <path
          d="M24 128q7 22 27 35m98 0q20-13 27-35"
          fill="none"
          stroke="currentColor"
        />
        <text textAnchor="middle">
          <textPath href="#seal-top" startOffset="50%">
            FAMILIENBETRIEB
          </textPath>
          <textPath href="#seal-bottom" startOffset="50%">
            SEIT 1933
          </textPath>
        </text>
        <path d="m19 99 3 6 5 3-5 3-3 6-3-6-5-3 5-3zm162 0 3 6 5 3-5 3-3 6-3-6-5-3 5-3z" />
      </svg>
      <Image
        src="/assets/images/brand/wappen.svg"
        alt=""
        width={407}
        height={308}
        loading="eager"
      />
    </Link>
  )
}

export default function EnhancedHero() {
  const [active, setActive] = useState(0)
  const [status, setStatus] = useState<OpenStatus | null>(null)
  const { title, detail } = getStatusLabel(status)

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
          Homburg-Kirrberg
        </div>
        <div className={styles.brand}>
          <h1>
            Bäckerei <em>Heusser</em>
          </h1>
          <BakerySeal />
        </div>
        <p>Täglich frisch aus der Backstube.</p>
        <div className={styles.choices}>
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
            <AccessTimeRounded />
            <span aria-live="polite" aria-atomic="true">
              <strong>{title}</strong>
              {detail && <span>{detail}</span>}
            </span>
            <KeyboardArrowDownRounded />
            <span className={styles.srOnly}>Zu den Öffnungszeiten</span>
          </a>
        </div>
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
