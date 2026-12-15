import Link from 'next/link'
import type { ReactNode } from 'react'
import styles from './subpage.module.css'

interface BreadcrumbProps {
  current: string
  parent?: { href: string; label: string }
}

export function Breadcrumbs({ current, parent }: BreadcrumbProps) {
  return (
    <nav aria-label="Seitenpfad" className={styles.crumbs}>
      <Link href="/">Startseite</Link>
      {parent && <Link href={parent.href}>{parent.label}</Link>}
      <span aria-current="page">{current}</span>
    </nav>
  )
}

interface Props {
  title: string
  accent?: string
  current?: string
  image?: keyof typeof images
  children?: ReactNode
}

const images = {
  croissants: '/assets/images/bakery/croissants.webp',
  brezeln: '/assets/images/bakery/brezeln.webp',
  laden: '/assets/images/optimized/bakery/artisan-croissants-original.webp',
}

export default function Hero({
  title,
  accent,
  current = title,
  image,
  children,
}: Props) {
  return (
    <div className={styles.hero} data-image={image}>
      {image && (
        <div
          className={styles.photo}
          style={{ backgroundImage: `url(${images[image]})` }}
        />
      )}
      <div className={styles.width}>
        <Breadcrumbs current={current} />
        <h1>
          {title}
          {accent && (
            <>
              {' '}
              <em>{accent}</em>
            </>
          )}
        </h1>
        {children}
      </div>
    </div>
  )
}
