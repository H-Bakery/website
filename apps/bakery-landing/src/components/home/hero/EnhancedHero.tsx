'use client'

import React, { useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import ArrowForward from '@mui/icons-material/ArrowForward'
import ArrowBack from '@mui/icons-material/ArrowBack'
import Leaf from '../../icons/Leaf'
import BakerySeal from '../../BakerySeal'
import OpeningStatus from './OpeningStatus'
import styles from './hero.module.css'

const scenes = [
  {
    src: '/assets/images/bakery/brot.webp',
    alt: 'Runder Brotlaib mit Ährenmuster in der Kruste',
    width: 1774,
    height: 887,
  },
  {
    photo: 'theke',
    src: '/assets/images/optimized/bakery/artisan-croissants-original.webp',
    mobile: '/assets/images/optimized/bakery/artisan-croissants-medium.webp',
    alt: 'Ladentheke mit Gebäck und Brotregal in Kirrberg',
    caption: 'Bei uns im Laden in Kirrberg.',
    width: 1536,
    height: 1152,
  },
  {
    src: '/assets/images/bakery/croissants.webp',
    alt: 'Goldbraune Croissants auf einem Holztisch',
    width: 1774,
    height: 887,
  },
  {
    photo: 'regal',
    src: '/assets/images/optimized/bakery/fresh-bread-hero-original.webp',
    mobile: '/assets/images/optimized/bakery/fresh-bread-hero-medium.webp',
    alt: 'Reihen frisch gebackener Laibe in unserem Brotregal',
    caption: 'Ein Blick ins Brotregal.',
    width: 1152,
    height: 1536,
  },
  {
    src: '/assets/images/bakery/brezeln.webp',
    alt: 'Drei Laugenbrezeln mit grobem Salz',
    width: 1774,
    height: 887,
  },
  {
    photo: 'backstube',
    src: '/assets/images/bakery/1933.jpg',
    alt: 'Bäcker mit frischen Broten vor dem Backofen im Jahr 1933',
    caption: 'Unsere Backstube im Jahr 1933.',
    width: 1000,
    height: 999,
  },
]

export default function EnhancedHero() {
  const [active, setActive] = useState(0)
  const start = useRef<React.Touch | null>(null)
  const step = (delta: number) => {
    setActive((index) => (index + delta + scenes.length) % scenes.length)
  }

  return (
    <div
      className={styles.hero}
      onTouchStart={(event) => {
        start.current =
          event.touches.length === 1 &&
          !(event.target as Element).closest('a,button')
            ? event.touches[0]
            : null
      }}
      onTouchCancel={() => {
        start.current = null
      }}
      onTouchEnd={(event) => {
        const first = start.current
        start.current = null
        if (!first) return
        const last = event.changedTouches[0]
        const dx = last.clientX - first.clientX
        const dy = last.clientY - first.clientY
        if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          step(dx < 0 ? 1 : -1)
        }
      }}
    >
      <div className={styles.backdrop}>
        {/* Nur das sichtbare Motiv und seine beiden Nachbarn laden. */}
        {scenes.map(({ src, mobile, alt, photo, width, height }, i) => {
          const distance = Math.abs(i - active)
          if (distance > 1 && distance !== scenes.length - 1) return null
          return (
            <picture key={src}>
              {mobile && <source media="(max-width: 600px)" srcSet={mobile} />}
              <Image
                src={src}
                alt={alt}
                className={i === 0 ? styles.intro : undefined}
                data-photo={photo}
                aria-hidden={active !== i}
                loading="eager"
                fetchPriority={active === i ? 'high' : 'low'}
                width={width}
                height={height}
              />
            </picture>
          )
        })}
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
          <Link
            className={styles.seal}
            href="/about"
            aria-label="Über uns – Bäckerhandwerk seit 1933"
          >
            <BakerySeal eager />
          </Link>
        </div>
        <p>{scenes[active].caption ?? 'Täglich frisch aus der Backstube.'}</p>
        <div className={styles.choices}>
          <div className={styles.actions}>
            <Link href="/products">
              Sortiment entdecken <ArrowForward />
            </Link>
            <a href="#vegan">
              <Leaf /> Vegan
            </a>
          </div>
          <OpeningStatus href="#location-hours" />
        </div>
      </div>
      <div
        className={styles.controls}
        role="group"
        aria-label="Bilder aus dem Bäckerhandwerk"
      >
        <span aria-live="polite" aria-atomic="true">
          <span className={styles.srOnly}>{scenes[active].alt}, Bild </span>
          {String(active + 1).padStart(2, '0')}
          <span className={styles.line} aria-hidden="true">
            <span
              style={{
                width: `${100 / scenes.length}%`,
                transform: `translateX(${active * 100}%)`,
              }}
            />
          </span>
          <span className={styles.srOnly}> von </span>
          {String(scenes.length).padStart(2, '0')}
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
