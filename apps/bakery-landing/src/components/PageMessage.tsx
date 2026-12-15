import type { ReactNode } from 'react'
import Link from 'next/link'
import { LEGAL } from '../config/legal'
import page from './subpage.module.css'

export default function PageMessage({
  title,
  children,
  reset,
}: {
  title: string
  children: ReactNode
  reset?: () => void
}) {
  return (
    <div className={`${page.page} ${page.message}`}>
      <p className={page.kicker}>{reset ? 'Bäckerei Heusser' : 'Fehler 404'}</p>
      <h1 className={page.title}>{title}</h1>
      <p>{children}</p>
      <div className={page.actions}>
        {reset && (
          <button className={page.button} onClick={reset}>
            Erneut versuchen
          </button>
        )}
        <Link className={reset ? page.secondary : page.button} href="/">
          Zur Startseite
        </Link>
        {!reset && (
          <Link className={page.secondary} href="/products">
            Zum Sortiment
          </Link>
        )}
      </div>
      <a className={page.link} href={LEGAL.phoneHref}>
        Rufen Sie uns an: {LEGAL.phone}
      </a>
    </div>
  )
}
