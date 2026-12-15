import type { ReactNode } from 'react'
import Hero from '../Hero'
import page from '../subpage.module.css'
import styles from './legal.module.css'

interface LegalPageProps {
  title: string
  icon: ReactNode
  links: Record<string, string>
  children: ReactNode
}

export function LegalPage({ title, icon, links, children }: LegalPageProps) {
  return (
    <div className={page.page}>
      <Hero title={title} />
      <div className={`${styles.layout} ${page.width} ${page.block}`}>
        <nav className={styles.nav} aria-label="Auf dieser Seite">
          <div>{icon}Auf dieser Seite</div>
          {Object.entries(links).map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
            </a>
          ))}
        </nav>
        <article className={styles.article}>
          {children}
          <a className={page.link} href="#inhalt">
            Nach oben ↑
          </a>
        </article>
      </div>
    </div>
  )
}

interface SectionProps {
  id?: string
  title: string
  children: ReactNode
  level?: 'h2' | 'h3'
}

export function LegalSection({
  id,
  title,
  children,
  level: Heading = 'h2',
}: SectionProps) {
  return (
    <section id={id}>
      <Heading>{title}</Heading>
      {children}
    </section>
  )
}

export function P({ children }: { children: ReactNode }) {
  return <p>{children}</p>
}
